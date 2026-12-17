"use client";

/** H5: approval routing and durable original-command recovery, using the established H5 forms. */
import { permName } from "@/lib/admin/rbac-labels";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowUpDown, BarChart3, CalendarCheck, CircleSlash, Dices, Gift, Lock, Pencil, Plus, RefreshCw, ShieldCheck, Sparkles, Trophy, Users,
} from "lucide-react";
import {
  BlockState, Button, Change, ChartLegend, ChartReadout, ColumnChart, Conclusion, ConfigList, ConfigRow, Fact, Facts, Notice, PageHeader, PageTabs, Panel,
  ListBand, SegmentBar, Stat, StatBand, StatusTag, StepBar, useTabIds, Explain,
} from "@/app/components/rd";
import { OperationConfirmModal, usePendingReplayDeadline, type BusinessFormValue } from "../design-kit";
import { useVerifiedRelease, VerifiedReleaseButton, rejectedTag } from "../verified-release";
import {
  fetchH5CheckIn,
} from "@/lib/admin/h-client";
import { h5Amount, h5RuleWriteRefusal, h5StreakReward, h5WholeReward, parseH5Model } from "@/lib/admin/h5-contract";
import { h5OriginalNonMultiplierPowerUpSummary, h5PowerUpDayChange, useH5Mutations, type H5Change, type H5PendingCommand } from "@/lib/admin/use-h5-mutations";
import { HApprovalRequired } from "@/lib/admin/h-approval-required";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { nextRecoveryDeadline } from "@/lib/admin/abe-recovery-access";
import { findHighOp } from "@/lib/admin/high-ops-registry";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { useHConflictDraft } from "@/lib/admin/use-h-conflict-draft";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { isHGrowthReadConflict } from "@/lib/admin/h-write-conflict";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { businessClock, businessStamp, businessZone } from "@/lib/admin/business-time";
import { useReach } from "@/lib/nav/use-reach";
import type { ActionConfirmReq, HCtx } from "./types";
import { hApprovalReconfirm } from "./h-approval-reconfirm";
import { H4_MISSING_ORIGINAL, h4ReadConflict, H4StaleNote } from "./h4-legacy-parts";
import { EARN_CREATE_TARGET, earnCreateRequest } from "./h5-earn-create";
import {
  CheckInStrip, H5RecoveryNotice, MilestoneTrack, acknowledgedTag, amountText, countText, dayNumber, expiredTag, legacyRewardName, pendingTag,
  positiveInteger, rewardKindText, streakRewardView, unknownTag,
  type CheckInRule, type EarnMilestone, type H5Model, type H5RecoveryRow, type PowerUp, type StreakMilestone, type StripMilestone,
} from "./h5-parts";

/** 读取失败后按「重试」读到了：焦点落在第一块的标题（外层 .h5-page 是 display: contents，接不到焦点，BUG-710）。 */
const H5_FIRST_TITLE = { get current() { return document.querySelector<HTMLElement>(".h5-page .rd-panel-title"); } };

function text(value: unknown, fallback = "-") {
  if (value == null || value === "") return fallback;
  return String(value);
}

function rewardDestination(value: unknown) {
  const path = text(value, "");
  return ({
    "/team": "团队成长页",
    "/me/rewards": "我的奖励页",
    "/wallet/staking": "质押活动页",
    "/market/genesis": "创世节点 资格页",
  } as Record<string, string>)[path] ?? "相关权益页";
}

function decimalText(value: string) {
  return value.trim().replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

function streakDayText(day: string) {
  const trimmed = day.trim().replace(/^第\s*/, "");
  const match = trimmed.match(/^(\d+\+?)\s*天$/);
  return match ? `${match[1]} 天` : trimmed;
}

/** 谁来批：签到规则走旧规则审批，另一位有审批批准权限和签到规则修改权限的管理员就能批；成长、收益、连签的专用审批要另一位超级管理员。 */
const RULE_APPROVER = "另一位超级管理员";
const RULE_APPROVER_RIGHTS = "审批批准权限和签到规则修改权限";
const FUND_APPROVER = "另一位超级管理员";
const FUND_APPROVER_RIGHTS = "审批批准权限";
/** 待审批标签的说明：签到规则只能走审批；连签、成长、收益在别处仍能直接收紧，收紧后这张单批准时会被拒。 */
const RULE_PENDING_NOTE = "批准前仍按现在的值；审批结束前这页不能再改这一项。";
const FUND_PENDING_NOTE = "批准前仍按现在的值，这页不能再改这一项；别处直接调低仍会生效，之后这张单批准时会被拒。";

/** 签到规则的单位和说明，按规则键取；没列的键按后端原文显示。 */
const RULE_COPY: Record<string, { unit?: string; what: string; effect: string; fixed?: string }> = {
  baseline: { unit: "UVT", what: "每次签到固定给的 UVT，幸运倍率只乘这一项", effect: "批准后之后每次签到按新值发；已经签到的不变。调高会让平台每天多付 UVT。" },
  bonus7: { unit: "UVT", what: "连签每满 7 天（第 7、14、21… 天）那次签到另外加的 UVT", effect: "批准后之后满 7 天的签到按新值加；已经签到的不变。调高会让平台多付 UVT。" },
  p15: { unit: "%", what: "签到时基础奖励抽中 1.5 倍的机会", effect: "批准后之后的签到按新概率抽；已经签到的不变。调高会让用户平均多拿 UVT。" },
  p2: { unit: "%", what: "签到时基础奖励抽中 2 倍的机会", effect: "批准后之后的签到按新概率抽；已经签到的不变。调高会让用户平均多拿 UVT。" },
  luckyMultiplierMax: { fixed: "2×", what: "抽倍率最高一档是 2 倍", effect: "固定值，后台不能改。" },
  revive: { unit: "张", what: "原来设计的每次补签用几张补救卡", effect: "不影响补签：用户补签每次扣 1 张补救卡。" },
  interval: { what: "原来设计的签到检查间隔", effect: "不影响签到：每天按日期签一次。" },
  broken: { unit: "小时", what: "原来设计的断签判定时长", effect: "不影响签到：按日期判断，昨天没签今天从第 1 天算。" },
  brokenHours: { unit: "小时", what: "原来设计的断签判定时长", effect: "不影响签到：按日期判断，昨天没签今天从第 1 天算。" },
  saver: { what: "原来设计的补签卡设置", effect: "不影响签到：恢复连签按用户手里的补救卡算。" },
  reviveCards: { what: "原来设计的补签卡设置", effect: "不影响签到：恢复连签按用户手里的补救卡算。" },
};
/** 后端标了不可配置，或这个键的新修改会被拒：已停用，只显示以前存的值。 */
const retiredRule = (rule: CheckInRule) => rule.configurable === false || h5RuleWriteRefusal(rule.key) !== undefined;
const STRIP_RULE_KEYS = new Set(["baseline", "bonus7"]);

function ruleValueText(rule: CheckInRule) {
  const copy = RULE_COPY[rule.key];
  if (copy?.fixed) return copy.fixed;
  const cur = text(rule.cur, "—");
  if (cur === "—" || !copy?.unit) return cur;
  return copy.unit === "%" ? `${cur}%` : `${cur} ${copy.unit}`;
}

type H5Confirm = ActionConfirmReq & { target: string; commandKey?: string; original?: H5PendingCommand; conflict?: Pick<H5Change, "name" | "before" | "after">; confirmLabelForValue?: (value?: string) => string; directionOf?: (values: Record<string, string>) => "approval" | "direct" | null };

type Tab = "rules" | "streak" | "power" | "earn" | "idle";

export function H5DailyMilestones({ ctx }: { ctx: HCtx }) {
  const { toast } = ctx;
  const session = useAdminAuth(s => s.session);
  const canRuleWrite = !!session?.authorities.includes("growth_h5_rule_write");
  const canWrite = !!session?.authorities.includes("growth_h5_write");
  const canWriteTick = useAdminAuth(({ session }) => !!session
    && ["superadmin", "super"].includes(session.role)
    && session.authorities.includes("growth_h5_tick_write"));
  const reach = useReach();
  const tabIds = useTabIds();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [model, setModel] = useState<H5Model | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readAt, setReadAt] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("rules");
  const [mc, setMc] = useState<H5Confirm | null>(null);
  const fresh = useRef(false);
  const confirmation = useRef(mc);
  confirmation.current = mc;
  const conflictDraft = useHConflictDraft(!loading && !error && fresh.current, {
    readConflict: afterRead => h4ReadConflict(async () => {
      const request = confirmation.current;
      await reload(true);
      const found = await afterRead(() => {
        setStale(request?.conflict ? { ...request.conflict, reopened: true } : null);
        setMc(current => current === request ? null : current);
      });
      if (!found) throw new ConfirmReadConflict(undefined, H4_MISSING_ORIGINAL, true);
    }),
  });
  const [approvalLabel, setApprovalLabel] = useState(false);
  // 成长权益这一笔的方向，填了有效新值才有（OP-19、OP-25）。
  const [powerDirection, setPowerDirection] = useState<"approval" | "direct" | null>(null);
  const openActionConfirm = (req: H5Confirm) => {
    if (!req.original && (!fresh.current || mutations.record(req.target))) {
      toast("请先在页面上方核对原操作并成功刷新签到数据，再发起新的修改。");
      return;
    }
    const reopened = conflictDraft.reopenedAfterConflict, facts = req.facts;
    // 别人先改过、读取最新后重开：框里也说清现在值已换成最新、理由要重填（OP-97）。
    const shown: H5Confirm = reopened ? { ...req, facts: (value?: string, businessValue?: BusinessFormValue) => <><H4StaleNote />{typeof facts === "function" ? facts(value, businessValue) : facts}</> } : req;
    const next = conflictDraft.action(shown, () => !!mutations.record(req.target)), values = next.getPendingBusinessValue?.();
    setApprovalLabel(next.businessForm?.kind === "multi-field" && values ? next.businessForm.amplifies?.(values) ?? false : false);
    setPowerDirection(values && next.directionOf ? next.directionOf(values) : null);
    setMc(next);
  };

  const reload = async (reportConflictError = false) => {
    fresh.current = false;
    setLoading(true);
    try {
      setModel(parseH5Model(await fetchH5CheckIn()));
      fresh.current = true;
      setReadAt(Date.now());
      setError(null);
    } catch (err) {
      setError(displayAdminReadError(err));
      if (reportConflictError) throw err;
    } finally {
      setLoading(false);
    }
  };

  const mutations = useH5Mutations(toast, async (commandKey) => {
    fresh.current = false;
    if (commandKey) setMc(current => current && (current.original?.commandKey ?? current.commandKey) === commandKey ? null : current);
    await reload();
  }, () => fresh.current);
  const verifiedRelease = useVerifiedRelease(toast);
  usePendingReplayDeadline(nextRecoveryDeadline(mutations.records));
  // 保存被「别人先改过」拒绝：页面已重读，留住这次要改的内容给运营对照。
  const [stale, setStale] = useState<{ name: string; before: string; after: string; reopened?: boolean } | null>(null);
  const runChange = async (change: Parameters<typeof mutations.run>[0]) => {
    const request = confirmation.current;
    try { await mutations.run(change, commandKey => { if (request) request.commandKey = commandKey; }); setStale(null); } catch (error) {
      if (isHGrowthReadConflict(error)) {
        fresh.current = false;
        if (request) request.conflict = { name: change.name, before: change.before, after: change.after };
        setStale(null);
      }
      throw error;
    }
  };

  const refresh = async () => {
    setMc(null);
    await mutations.refreshTickets();
    await reload();
  };
  useEffect(() => {
    void reload();
  }, []);

  const proposal = (op: string, values: Record<string, unknown>) => {
    const def = findHighOp(op)!;
    return { command: def.buildCommand(values), target: def.buildTarget(values), type: def.type, amplifies: def.amplifies, roleGate: def.gateLabel };
  };

  const approveRuleTag = <StatusTag tone="progress" filled explain={`${RULE_APPROVER}批准后才生效，提交人不能批自己的；批准前仍按现在的值。`}>批准后生效</StatusTag>;
  const ruleApproverFacts = <>
    <Fact k="谁来批">{`${RULE_APPROVER}，不能是提交人`}</Fact>
    <Fact k="需有权限">{RULE_APPROVER_RIGHTS}</Fact>
  </>;
  const fundApproverFacts = (when: string, op: "h5_streak_milestone" | "h5_power_up_config" | "h5_earn_milestone") => <>
    <Fact k="谁来批">{`${when}：${FUND_APPROVER}，不能是提交人`}</Fact>
    <Fact k="审批单名称">{`「${findHighOp(op)!.action}」`}</Fact>
    <Fact k="需有权限">{FUND_APPROVER_RIGHTS}</Fact>
  </>;

  const openRule = (rule: CheckInRule, original?: H5PendingCommand) => {
    const snapshot = original?.change.snapshot ?? model!;
    const target = `rule:${rule.key}`;
    const current = text(rule.cur);
    const isProbability = rule.key === "p15" || rule.key === "p2";
    const currentNumber = current;
    const name = operatorCopyText(rule.name);
    const copy = RULE_COPY[rule.key];
    const submit = async (reason: string, value?: string) => {
      if (!value) throw new Error("value is required");
      const nextValue = value.trim();
      if (["baseline", "bonus7"].includes(rule.key) && !h5WholeReward(nextValue)) throw new Error("CHECKIN_REWARD_POSITIVE_INTEGER_REQUIRED");
      await runChange({ target, action: `签到规则 · ${operatorCopyText(rule.name)}`, name: `签到规则 · ${operatorCopyText(rule.name)}`,
        before: rule.cur, after: nextValue, success: "已提交，等待审批后执行", reason, snapshot,
        editValue: isProbability ? undefined : nextValue, businessValue: isProbability ? { [rule.key]: nextValue } : undefined,
        approvalRequired: true, proposal: { ...proposal("h5_checkin_rule", { ruleKey: rule.key, value: nextValue, expectedValue: rule.cur }),
          amplifies: isProbability && Number(nextValue) > Number(currentNumber) },
      });
    };
    const ruleBrief = { impact: copy?.effect ?? "批准后之后的签到按新值；已经签到的不变。", check: "核对新值和单位；理由写清依据或工单号。" };
    if (isProbability) {
      const other = snapshot.rules.find((item) => item.key === (rule.key === "p15" ? "p2" : "p15"));
      if (!other || !other.cur.trim() || !rule.cur.trim()) {
        toast("没有读到幸运倍率的设置。");
        return;
      }
      const otherProbability = Number(other.cur);
      openActionConfirm({ target, original, briefKind: "config", reasonPlaceholder: "例如：活动方案或工单号",
        action: `签到规则 · ${operatorCopyText(rule.name)}`,
        title: `调整${name}`,
        detail: <>每档概率必须在 0–100%，两档合计不能超过 100%。另一档当前为 {otherProbability}%。批准后生效。</>,
        effect: approveRuleTag,
        facts: (
          <Facts>
            <Fact k="现在" lead unit="%">{current}</Fact>
            <Fact k={operatorCopyText(other.name)}>{`${text(other.cur, "—")}%，两档合计不能超过 100%`}</Fact>
            {ruleApproverFacts}
          </Facts>
        ),
        statedBrief: ruleBrief,
        coverageLead: "调高概率会让用户平均多拿 UVT",
        coverageCheck: "提交审批时不检查；批准时检查兑付覆盖率不低于红线，低于或算不准都拒绝。",
        confirmLabel: "提交审批",
        businessForm: {
          kind: "multi-field",
          requireAnyChange: true,
          amplifies: (values) => Number(values[rule.key]) > Number(currentNumber),
          fields: [{ key: rule.key, label: `${operatorCopyText(rule.name)}（%）`, inputKind: "number", current: currentNumber, min: 0, max: 100 }],
          feedback: (values) => {
            const raw = values[rule.key].trim();
            // 空着时只由必填在字段下报，不按 0 算合计、不报格式（OP-15、OP-17、DT-12）。
            if (!raw) return { message: "", invalid: false };
            const decimal = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw);
            const probability = Number(raw);
            // 非有效十进制（如仅输入「.」）时不拼 NaN% 合计，直接给格式提示（OP-17）。
            if (!decimal || !Number.isFinite(probability)) {
              return { field: rule.key, message: "概率请填写普通十进制数字，不支持科学计数法。", invalid: true };
            }
            const total = probability + otherProbability;
            const invalid = probability < 0 || probability > 100 || total > 100;
            return { message: `两档概率合计 ${Number(total.toFixed(4))}%；${probability < 0 || probability > 100 ? "单项概率必须在 0–100%" : total > 100 ? "两档合计不能超过 100%" : "符合单项范围和合计要求"}。`, invalid };
          },
        },
        run: (reason, _value, values) => submit(reason, values?.[rule.key]),
      });
      return;
    }
    if (rule.hot) {
      openActionConfirm({ target, original, briefKind: "config", reasonPlaceholder: "例如：活动方案或工单号",
        action: `签到规则 · ${operatorCopyText(rule.name)}`,
        title: `调整${name}`,
        detail: <>当前 <b>{current}</b>。批准后生效。</>,
        effect: approveRuleTag,
        facts: <Facts><Fact k="现在">{ruleValueText(rule)}</Fact>{ruleApproverFacts}</Facts>,
        statedBrief: ruleBrief,
        coverageCheck: "提交审批时不检查；批准时检查兑付覆盖率不低于红线，低于或算不准都拒绝。",
        confirmLabel: "提交审批",
        amplifies: true,
        edit: { kind: "number", current: currentNumber || current, disallowCurrent: true, unit: copy?.unit },
        run: submit,
      });
      return;
    }
    const idle = retiredRule(rule);
    const strip = STRIP_RULE_KEYS.has(rule.key);
    openActionConfirm({ target, original, briefKind: "config",
      action: `签到规则 · ${operatorCopyText(rule.name)}`,
      title: `调整${name}`,
      detail: <>当前 <b>{current}</b>。批准后生效。</>,
      effect: approveRuleTag,
      statedBrief: ruleBrief,
      content: (
        <div className="rd-stack">
          {idle && <Notice tone="warn" title="这一项已停用">不影响签到，新的修改会被拒绝。</Notice>}
          <Facts>
            {strip && !positiveInteger(current) && <Fact k="现在的值" tone="warn">不是正整数，App 发不出，用户签到会失败</Fact>}
            {ruleApproverFacts}
          </Facts>
        </div>
      ),
      edit: { kind: strip || rule.key === "broken" || rule.key === "brokenHours" ? "number" : "text", current: rule.cur, disallowCurrent: true, unit: copy?.unit,
        label: strip ? `新值（${copy?.unit}，正整数）` : copy?.unit ? `新值（${copy.unit}）` : "新值",
        validate: strip ? (value) => h5WholeReward(value) ? undefined : displayAdminError(new Error("CHECKIN_REWARD_POSITIVE_INTEGER_REQUIRED")) : undefined },
      confirmLabel: "提交审批",
      reasonPlaceholder: "例如：活动方案或工单号",
      run: submit,
    });
  };

  const openStreak = (milestone: StreakMilestone, original?: H5PendingCommand) => {
    const snapshot = original?.change.snapshot ?? model!;
    const target = `streak:${milestone.id}`;
    const legacy = legacyRewardName(milestone.reward);
    const view = streakRewardView(milestone.reward, milestone.kind, operatorCopyText);
    openActionConfirm({ target, original, briefKind: "config", reasonPlaceholder: "例如：活动方案或工单号",
      action: `连签里程碑 · ${milestone.day}`,
      title: `改连签 ${milestone.day}奖励`,
      detail: legacy ? <>当前是 <b>{view.main}</b>，名称还是旧写法「{view.legacyName}」。</> : <>当前奖励 <b>{view.main}</b>。</>,
      effect: <StatusTag tone="neutral" icon={ArrowUpDown} explain={<>
        <p>数量变多，或换成 UVT、USDT、转盘票里别的一种：提交审批，{FUND_APPROVER}批准后才生效，提交人不能批自己的。</p>
        <p>数量变少或不变、改成徽章：确认后立即生效。方向按系统记的真实种类和数量判断，不看名称里的数字。</p>
      </>}>变多要批准 · 变少立即生效</StatusTag>,
      facts: (
        <Facts>
          <Fact k="连签">{milestone.day}</Fact>
          <Fact k="现在的奖励">{view.main}</Fact>
          {legacy
            ? <Fact k="名称" tone="warn">{`${view.legacyName}（旧名称，改时换成新写法）`}</Fact>
            : <Fact k="种类">{rewardKindText(milestone.kind)}</Fact>}
          {fundApproverFacts("变多或换种类", "h5_streak_milestone")}
        </Facts>
      ),
      statedBrief: { impact: "改的是之后的领取：还没领的人领到新奖励，已经领过的不补不退；不给任何人直接发奖。", check: "核对奖励的种类和数量；理由写清依据或工单号。" },
      coverageLead: "数量变多或换成别的资金、转盘票，平台会多付",
      coverageCheck: "提交审批时和批准时都检查兑付覆盖率不低于红线；变少、不变、改成徽章不检查。",
      amplifies: true,
      edit: { kind: "text", current: milestone.reward, disallowCurrent: true, currentLabel: "现在的名称", hint: "写一种：+5 UVT、+0.5 USDT、转盘票 ×2；数量要大于 0，UVT、USDT 最多 6 位小数，转盘票填整数",
        validate: value => { const issue = h5StreakReward(value).issue; return issue ? displayAdminError(new Error(issue)) : undefined; } },
      confirmLabelForValue: value => value && h5StreakReward(value).amount && h5StreakReward(value).type.toLowerCase() !== milestone.kind?.toLowerCase() ? "提交审批" : "确认提交",
      run: async (reason, value) => {
        if (!value) throw new Error("reward is required");
        const reward = value.trim();
        const parsed = h5StreakReward(reward);
        if (parsed.issue) throw new Error(parsed.issue);
        await runChange({ target, action: `连签里程碑 · ${milestone.day}`, name: `连签里程碑 · ${milestone.day}`, before: milestone.reward, after: reward,
          success: `连签 ${milestone.day} 奖励已更新`, reason, snapshot, editValue: reward,
          direct: { path: `/check-in/streak-milestones/${milestone.id}`, body: { key: "reward", value: reward, expectedValue: milestone.reward } },
          proposal: proposal("h5_streak_milestone", { milestoneId: milestone.id, reward, expectedReward: milestone.reward }),
          approvalRequired: parsed.amount !== undefined && parsed.amount > BigInt(0) && parsed.type.toLowerCase() !== milestone.kind?.toLowerCase(),
        });
      },
    });
  };

  const openPowerUp = (powerUp: PowerUp, original?: H5PendingCommand) => {
    const snapshot = original?.change.snapshot ?? model!;
    const target = `power:${powerUp.id}`;
    const multiplier = powerUp.effectType === "CHECKIN_MULTIPLIER";
    const originalSummary = original && h5OriginalNonMultiplierPowerUpSummary(original);
    const name = operatorCopyText(powerUp.label);
    const currentNote = text(powerUp.note, "");
    const validDay = (value: string) => /^\d+(?:\.0+)?$/.test(value) && Number(value) >= 1 && Number(value) <= 365;
    const validNote = (value: string) => /^\d+(?:\.\d{1,4})?$/.test(value) && (h5Amount(value) ?? BigInt(0)) > BigInt(0) && Number(value) < 100000000;
    // 徽章的天数打开时是空的（OP-19）：空值或填坏的天数不算提前。
    const amplifies = (values: Record<string, string>) => multiplier && (validDay(values.day ?? "") && Number(values.day) < powerUp.day
      || (h5Amount(values.note) ?? BigInt(0)) > (h5Amount(currentNote) ?? BigInt(0)));
    const hasChange = (values: Record<string, string>) => Number(values.day) !== powerUp.day
      || multiplier && h5Amount(values.note ?? "") !== h5Amount(currentNote);
    const directionOf = (values: Record<string, string>): "approval" | "direct" | null => {
      if (!validDay(values.day ?? "") || multiplier && !validNote(values.note ?? "")) return null;
      return !hasChange(values) ? null : amplifies(values) ? "approval" : "direct";
    };
    openActionConfirm({ target, original, briefKind: "config", reasonPlaceholder: "例如：活动方案或工单号", directionOf,
      action: `连续签到成长奖励 · ${operatorCopyText(powerUp.label)}`,
      title: `调整${name}`,
      detail: <>当前连续签到 <b>{powerUp.day}</b> 天解锁。{multiplier && "签到倍率会改变用户每天签到拿多少。"}</>,
      effect: multiplier ? <StatusTag tone="neutral" icon={ArrowUpDown} explain={<>
        <p>提前解锁或调高倍率：提交审批，{FUND_APPROVER}批准后才生效，提交人不能批自己的。</p>
        <p>推后或调低倍率：确认后立即生效。已经激活的权益不收回。</p>
      </>}>提前、调高要批准 · 其余立即生效</StatusTag> : powerEffectTag("direct", false),
      facts: (
        <Facts>
          <Fact k="现在">{`连签第 ${powerUp.day} 天解锁 · ${multiplier ? `签到奖励 ×${currentNote || "—"}` : `前往${rewardDestination(powerUp.downstream)}`}`}</Fact>
          <Fact k="怎么拿到">用户连签到这一天后，在 App 签到页自己激活</Fact>
          {multiplier && <Fact k="已激活的人">改倍率后，之后每天签到也按新倍率</Fact>}
          {(multiplier || original?.request.kind === "approval") && fundApproverFacts(multiplier ? "提前或调高" : "原审批单", "h5_power_up_config")}
        </Facts>
      ),
      statedBrief: (values) => {
        if (originalSummary) return { impact: `原操作：${originalSummary}。`, check: "核对原操作和理由。" };
        const check = multiplier ? "核对天数和倍率；理由写清依据或工单号。" : "核对解锁天数；理由写清依据或工单号。";
        const direction = directionOf(values);
        return direction === "approval"
          ? { impact: `提前解锁或调高倍率会让平台多付 UVT：提交审批，${FUND_APPROVER}批准后才生效。已有的签到记录不变。`, check }
          : direction === "direct"
            ? { impact: "确认后立即生效：之后达到天数的人按新设置激活；已经激活的权益不收回，已有的签到记录不变。", check }
            : { impact: "之后达到天数的人按新设置激活；已经激活的权益不收回，已有的签到记录不变。", check };
      },
      coverageLead: multiplier ? "提前解锁或调高倍率会让平台多付 UVT" : undefined,
      coverageCheck: multiplier ? "提交审批时和批准时都检查兑付覆盖率不低于红线，低于或算不准都拒绝。" : undefined,
      amplifies: false,
      businessForm: {
        kind: "multi-field",
        // 非倍率权益不显示说明文字：重开的原操作可能只改了说明文字，看不到改动也要能按原操作重试。
        requireAnyChange: multiplier ? hasChange : !original,
        amplifies,
        onFieldChange: (_key, values) => { setApprovalLabel(amplifies(values)); setPowerDirection(directionOf(values)); return values; },
        feedback: values => {
          const day = Number(values.day);
          const badDay = !/^\d+(?:\.0+)?$/.test(values.day) || !Number.isInteger(day) || day < 1 || day > 365;
          const badNote = multiplier && (!/^\d+(?:\.\d{1,4})?$/.test(values.note) || (h5Amount(values.note) ?? BigInt(0)) <= BigInt(0) || Number(values.note) >= 100000000);
          return { invalid: badDay || badNote, message: badDay ? "解锁天数须为 1–365 天的整数" : badNote ? displayAdminError(new Error("POWER_UP_MULTIPLIER_INVALID")) : "", field: badDay ? "day" : "note" };
        },
        fields: [
          // 徽章只改天数，是单值修改：新值留空，现在的天数看「现在」那一行（OP-19）。
          { key: "day", label: "解锁天数", inputKind: "number", current: String(powerUp.day), mustChoose: !multiplier, placeholder: "例如 30", help: "连签满几天解锁，1–365 天" },
          ...(multiplier ? [{ key: "note", label: "签到倍率", inputKind: "text" as const, current: text(powerUp.note, ""), placeholder: "例如 1.5", required: true, help: "激活后每天的签到奖励乘这个数；不能留空，最多 4 位小数" }] : []),
        ],
      },
      run: async (reason, _value, form) => {
        if (!form || !form.day) throw new Error("POWER_UP_EXPECTED_STATE_REQUIRED");
        if (powerUp.businessAvailable === false) throw new Error("H5_POWER_UP_BUSINESS_RETIRED");
        const day = Number(form.day);
        if (!/^\d+(?:\.0+)?$/.test(form.day) || !Number.isInteger(day) || day < 1 || day > 365) throw new Error("POWER_UP_DAY_INTEGER_REQUIRED");
        const note = form.note ?? "";
        if (multiplier && (!/^\d+(?:\.\d{1,4})?$/.test(note) || (h5Amount(note) ?? BigInt(0)) <= BigInt(0) || Number(note) >= 100000000)) throw new Error("POWER_UP_MULTIPLIER_INVALID");
        const days = h5PowerUpDayChange(powerUp.day, day);
        const auditValues = { beforeValue: `${days.before}；${currentNote}`, afterValue: `${days.after}；${note}` };
        const body = { day, expectedDay: powerUp.day, ...(multiplier ? { note, expectedNote: currentNote } : {}) };
        await runChange({ target, action: `连续签到成长奖励 · ${name}`, name: `连续签到成长奖励 · ${name}`,
          before: multiplier ? auditValues.beforeValue : days.before, after: multiplier ? auditValues.afterValue : days.after,
          success: `${name} 已更新`, reason, snapshot, businessValue: multiplier ? { day: form.day, note } : { day: form.day }, approvalRequired: amplifies(form),
          direct: { path: `/check-in/power-ups/${powerUp.id}/config`, body },
          proposal: multiplier ? proposal("h5_power_up_config", { powerUpId: powerUp.id, ...body }) : undefined,
        });
      },
    });
  };

  const openEarn = (milestone: EarnMilestone, original?: H5PendingCommand) => {
    const snapshot = original?.change.snapshot ?? model!;
    const target = `earn:${milestone.key}`;
    const list = snapshot.earnMilestones;
    const index = list.findIndex((item) => item.key === milestone.key);
    const prev = index > 0 ? list[index - 1] : undefined;
    const next = index >= 0 && index < list.length - 1 ? list[index + 1] : undefined;
    const amplifies = (values: Record<string, string>) => (h5Amount(values.threshold) ?? h5Amount(milestone.threshold)!) < h5Amount(milestone.threshold)!
      || (h5Amount(values.nex) ?? h5Amount(milestone.nex)!) > h5Amount(milestone.nex)!;
    const issue = (values: Record<string, string>) => {
      const threshold = h5Amount(values.threshold);
      const reward = h5Amount(values.nex);
      if (threshold === undefined || reward === undefined || threshold < BigInt(1000000) || threshold > BigInt("100000000000000") || reward > BigInt("100000000000000")) return "门槛为 1–100000000 USDT，奖励为 0–100000000 UVT，最多 6 位小数";
      if (prev && threshold <= h5Amount(prev.threshold)! || next && threshold >= h5Amount(next.threshold)!) return displayAdminError(new Error("EARN_MILESTONE_THRESHOLD_ORDER_INVALID"));
    };
    openActionConfirm({ target, original, briefKind: "config", reasonPlaceholder: "例如：活动方案或工单号",
      action: `收益里程碑 · ${milestone.threshold} USDT`,
      title: `调整收益里程碑 ${milestone.key}`,
      detail: <>当前门槛 <b>{amountText(milestone.threshold)} USDT</b>，奖励 <b>{amountText(milestone.nex)} UVT</b>。门槛要从小到大排列。</>,
      effect: <StatusTag tone="neutral" icon={ArrowUpDown} explain={<>
        <p>降门槛或加奖励：提交审批，{FUND_APPROVER}批准后才生效，提交人不能批自己的。</p>
        <p>提高门槛或减奖励：确认后立即生效。</p>
      </>}>降门槛、加奖励要批准 · 反方向立即生效</StatusTag>,
      facts: (
        <Facts>
          <Fact k="现在">{`累计收益满 ${amountText(milestone.threshold)} USDT，奖励 ${amountText(milestone.nex)} UVT`}</Fact>
          <Fact k="相邻的档">{`${prev ? `上一档 ${amountText(prev.threshold)} USDT` : "这是第一档"}；${next ? `下一档 ${amountText(next.threshold)} USDT` : "这是最后一档"}；门槛要从小到大`}</Fact>
          <Fact k="近 7 天达成">{milestone.weekTrigger == null ? "—" : `${countText(milestone.weekTrigger)} 次`}</Fact>
          {fundApproverFacts("降门槛或加奖励", "h5_earn_milestone")}
        </Facts>
      ),
      statedBrief: (values) => amplifies(values)
        ? { impact: `降门槛或加奖励会让平台多付 UVT：提交审批，${FUND_APPROVER}批准后才生效。已经达成的不重发、不追发。`, check: "核对门槛、奖励和前后两档的顺序；理由写清依据或工单号。" }
        : { impact: "确认后立即生效：还没达成的人按新门槛和奖励算；已经达成的不重发、不追发。", check: "核对门槛、奖励和前后两档的顺序；理由写清依据或工单号。" },
      coverageLead: "降门槛或加奖励会让平台多付 UVT",
      coverageCheck: "提交审批时和批准时都检查兑付覆盖率不低于红线，低于或算不准都拒绝。",
      amplifies: true,
      businessForm: {
        kind: "multi-field",
        requireAnyChange: true,
        amplifies,
        onFieldChange: (_key, values) => { setApprovalLabel(amplifies(values)); return values; },
        feedback: values => ({ invalid: !!issue(values), message: issue(values) ?? "" }),
        fields: [
          { key: "threshold", label: "门槛（累计收益 USDT）", inputKind: "number", current: String(milestone.threshold), placeholder: "500", help: "最多 6 位小数，在相邻两档之间" },
          { key: "nex", label: "奖励（UVT）", inputKind: "number", current: String(milestone.nex), placeholder: "250", help: "最多 6 位小数，可以是 0" },
        ],
      },
      run: async (reason, _value, form) => {
        if (!form) throw new Error("EARN_MILESTONE_AMOUNTS_REQUIRED");
        const invalid = issue(form);
        if (invalid) throw new Error(invalid);
        const threshold = decimalText(form.threshold);
        const nex = decimalText(form.nex);
        await runChange({ target, action: `收益里程碑 · ${milestone.threshold} USDT`, name: `收益里程碑 · ${milestone.key}`,
          before: `${milestone.threshold} USDT；${milestone.nex} UVT`, after: `${threshold} USDT；${nex} UVT`, success: `${milestone.key} 已更新`,
          reason, snapshot, businessValue: { threshold, nex }, approvalRequired: amplifies(form),
          direct: { path: `/earn-milestones/${encodeURIComponent(milestone.key)}`, body: { thresholdUsd: threshold, rewardNex: nex } },
          proposal: proposal("h5_earn_milestone", { milestoneKey: milestone.key, thresholdUsd: threshold, rewardNex: nex, expectedThresholdUsd: decimalText(milestone.threshold), expectedRewardNex: decimalText(milestone.nex) }),
        });
      },
    });
  };

  const openEarnCreate = (original?: H5PendingCommand) => openActionConfirm({
    ...earnCreateRequest({ snapshot: original?.change.snapshot ?? model!, approver: FUND_APPROVER, rights: FUND_APPROVER_RIGHTS, runChange }),
    original,
  });

  const openTick = (original?: H5PendingCommand) => {
    const snapshot = original?.change.snapshot ?? model!;
    const target = "tick:interval";
    const current = String(snapshot.tickInterval.seconds);
    const currentSeconds = current;
    openActionConfirm({ target, original, briefKind: "config",
      action: "收益里程碑触发检查间隔",
      title: "调整收益里程碑检查间隔",
      detail: <>当前 <b>{text(snapshot.tickInterval?.value, current)}</b>。目前没有任何地方按这个间隔检查收益里程碑，保存只改这一项的值。</>,
      effect: <StatusTag tone="progress" filled explain="保存后马上能读回新值。">立即保存</StatusTag>,
      statedBrief: { impact: "只改保存的值，不改变收益里程碑什么时候发：系统不按这个间隔自动检查，用户在 App 成就页主动领取。", check: "核对秒数；理由写清依据或工单号。" },
      content: (
        <div className="rd-stack">
          <Notice tone="warn" title="目前不影响收益里程碑">系统不按这个间隔自动检查，用户在 App 成就页主动领取。</Notice>
          <Facts>
            <Fact k="现在">{text(snapshot.tickInterval?.value, current)}</Fact>
            {snapshot.tickInterval?.seconds === 0 && <Fact k="现在的值" tone="warn">0 秒不在 1–60 秒内，是以前存下的值</Fact>}
            <Fact k="谁能改">有检查间隔修改权限的超级管理员</Fact>
          </Facts>
        </div>
      ),
      edit: { kind: "number", label: "秒数（1–60）", current: currentSeconds, disallowCurrent: true, min: 1, max: 60 },
      confirmLabel: "确认修改",
      reasonPlaceholder: "例如：工单号或核对依据",
      run: async (reason, value) => {
        if (!value || !/^\d+(?:\.\d+)?$/.test(value.trim()) || Number(value) < 1 || Number(value) > 60) throw new Error("TICK_INTERVAL_OUT_OF_RANGE");
        await runChange({ target, action: "收益里程碑触发检查间隔", name: "收益里程碑触发检查间隔", before: snapshot.tickInterval.value, after: `${value} 秒`,
          success: "收益里程碑触发检查间隔已更新", reason, snapshot, editValue: value, approvalRequired: false,
          direct: { path: "/earn-milestones/tick-interval", body: { key: "tick", value } },
        });
      },
    });
  };

  const auditHref = "/platform/audit?domain=H";
  const canAudit = reach("/platform/audit");
  const anyWrite = canRuleWrite || canWrite || canWriteTick;
  const pendingOf = (target: string) => {
    const original = mutations.record(target);
    return original?.ticket?.status === "pending" ? target.startsWith("rule:") ? { approver: RULE_APPROVER, note: RULE_PENDING_NOTE } : { approver: FUND_APPROVER, note: FUND_PENDING_NOTE } : undefined;
  };
  const blocked = (target: string) => mutations.record(target) ? "这一项有未结束的原操作，请先在页面上方核对" : !fresh.current ? "请先成功刷新签到数据" : undefined;
  const restore = (original: H5PendingCommand) => {
    const snapshot = original.change.snapshot;
    const [kind, ...idParts] = original.change.target.split(":");
    const id = idParts.join(":");
    if (original.change.target === EARN_CREATE_TARGET) openEarnCreate(original);
    else if (kind === "rule") openRule(snapshot.rules.find(item => item.key === id)!, original);
    else if (kind === "streak") openStreak(snapshot.streakMilestones.find(item => item.id === Number(id))!, original);
    else if (kind === "power") openPowerUp(snapshot.powerUps.find(item => item.id === Number(id))!, original);
    else if (kind === "earn") openEarn(snapshot.earnMilestones.find(item => item.key === id)!, original);
    else openTick(original);
  };
  const queryOriginal = async (original: H5PendingCommand) => {
    try {
      await mutations.query(original);
    } catch (err) {
      if (original.request.kind === "direct") toast(displayAdminError(err));
    }
  };
  const readLabel = (original: H5PendingCommand) => original.request.kind === "direct" ? "读取当前配置"
    : mutations.ticketReadErrors[original.commandKey] ? "重试" : "查询原操作";

  // 连签档后端存的旧名称（+5 NEX）原样标成旧名称，不让裸的 NEX 出现。
  const shownReward = (value: string) => /\bNEX\b/i.test(value) ? `旧名称「${value}」` : value;
  const recoveryRows: H5RecoveryRow[] = mutations.records.map((record) => {
    const readError = mutations.ticketReadErrors[record.commandKey];
    const state = mutations.recovery.state(record);
    const retryReason = mutations.retryReason(record);
    return {
      key: record.commandKey,
      name: record.change.name,
      change: <>{h5OriginalNonMultiplierPowerUpSummary(record) ?? `${shownReward(record.change.before)} → ${shownReward(record.change.after)}`}
        {readError && <span className="rd-note"> · 原审批单加载失败。{readError}{record.ticket && (record.ticketReadAt ? ` 显示 ${businessStamp(record.ticketReadAt)}（${businessZone().label}）读到的审批状态。` : " 显示上次读到的审批状态。")}</span>}
        {state.replayRejection && <span className="rd-note"> · 操作编号 {record.commandKey} · {retryReason}</span>}</>,
      submittedAt: record.createdAt,
      tag: record.ticket ? pendingTag(...(record.change.target.startsWith("rule:") ? [RULE_APPROVER, RULE_PENDING_NOTE] : [FUND_APPROVER, FUND_PENDING_NOTE]) as [string, string])
        : record.acknowledged ? acknowledgedTag() : state.replayRejection ? rejectedTag() : isRetryExpired(record) ? expiredTag(record.request.kind === "direct" ? "direct" : "approval") : unknownTag(record.request.kind === "direct" ? "direct" : "approval"),
      ticket: record.ticket?.id,
      actions: <>
        <Button size="sm" disabled={state.busy === "replay"} onClick={() => void queryOriginal(record)}>{readLabel(record)}</Button>
        {!state.expired && !record.acknowledged && !record.ticket && !state.replayRejection && <Button size="sm" disabledReason={retryReason} onClick={() => restore(record)}>按原操作重试</Button>}
        {state.replayRejection && !record.acknowledged && !record.ticket && <VerifiedReleaseButton disabled={!!state.busy} onClick={() => verifiedRelease.ask({ operation: record.change.name, target: h5OriginalNonMultiplierPowerUpSummary(record) ?? `${record.change.before} → ${record.change.after}`, createdAt: record.createdAt, getSnapshot: mutations.recovery.releaseSnapshot(record), release: () => mutations.release(record) })} />}
      </>,
    };
  });
  const unknownCount = mutations.records.filter(r => !r.ticket && !r.acknowledged).length;
  const pendingCount = mutations.records.filter(r => r.ticket).length;
  const builtCount = mutations.records.filter(r => !r.ticket && r.acknowledged).length;
  const recovery = (
    <H5RecoveryNotice title={[unknownCount && `${unknownCount} 个修改结果未知`, pendingCount && `${pendingCount} 个修改在等批准`, builtCount && `${builtCount} 个申请没查到进度`].filter(Boolean).join("；")} rows={recoveryRows}
      explain={<>
        <p>原修改（改的是哪一项、从多少到多少、理由）保存在这个浏览器标签页里。</p>
        <p>审批申请结果未知时，先「查询原操作」。明确查无、仍有修改权限且未超过 24 小时，才可「按原操作重试」。直接生效的修改可「读取当前配置」核对，现值不能证明原操作成没成。有效期内可用同一操作编号重试。超过 24 小时后保留记录，可继续核对。</p>
        <p>待审批、已建单：点「查询原操作」查看审批进度。</p>
        <p>结果确认之前，这页不能再改同一项。</p>
      </>}
      link={canAudit ? <Link className="rd-link" href={auditHref} prefetch={false}>去操作记录与审批 →</Link> : undefined} />
  );
  const staleNotice = stale && <Notice tone="warn" title={`没有保存：「${stale.name}」已被别人改过`}
    action={<Button size="sm" variant="ghost" onClick={() => setStale(null)}>知道了</Button>}>
    {`你打开时是 ${shownReward(stale.before)}，要改成 ${shownReward(stale.after)}。${stale.reopened ? "已读到最新值，确认框带着你填的内容重新打开了，理由要重填。" : loading ? "正在加载最新值。" : error || !model ? "最新值没读到，请点「刷新」。" : "页面已换成最新值；还要改请重新点「调整」核对。"}`}
  </Notice>;

  const header = (
    <PageHeader
      pageId="H5"
      title="签到与UVT奖励"
      summary="看签到情况和用户签到拿多少，维护签到和奖励规则。"
      meta={<span className="rd-toolbar">
        {readAt && <span>{businessClock(readAt)} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" loading={loading} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void refresh()}>刷新</Button>
      </span>}
      readOnly={!anyWrite ? `你只能查看；修改需要「${permName("growth_h5_write")}」等权限` : undefined}
    />
  );

  const activeCommand = mc ? mutations.record(mc.target) : undefined;
  // 成长权益的生效标签：填了有效新值按这一笔的方向写；按原操作重试时按原请求的路径写（OP-25、OP-37、OP-60）。
  const powerEffectTag = (direction: "approval" | "direct", retry: boolean) => direction === "approval"
    ? <StatusTag tone="progress" filled explain={retry ? "按原操作重试：原来提交的是审批申请，批准后才生效。" : `${FUND_APPROVER}批准后才生效，提交人不能批自己的；批准前仍按现在的设置。`}>批准后生效</StatusTag>
    : <StatusTag tone="progress" filled explain={retry ? "按原操作重试：原来是直接保存，重发成功就生效。" : "不用审批，确认后就按新设置；已经激活的权益不收回。"}>立即生效</StatusTag>;
  const retryCommand = mc?.original ?? activeCommand;
  const confirmEffect = !mc?.target.startsWith("power:") ? mc?.effect
    : retryCommand ? powerEffectTag(retryCommand.request.kind === "direct" ? "direct" : "approval", true)
    : powerDirection ? powerEffectTag(powerDirection, false) : mc.effect;
  const confirmModal = mc && (
    <OperationConfirmModal key={`${mc.target}:${mc.original?.commandKey ?? mc.formKey ?? "new"}`} briefKind={mc.briefKind}
      action={mc.action}
      title={mc.title}
      detail={mc.detail}
      amplifies={mc.amplifies}
      edit={mc.edit && mc.original ? { ...mc.edit, initialValue: mc.original.change.editValue } : mc.edit}
      businessForm={mc.businessForm}
      facts={mc.facts}
      effect={confirmEffect}
      content={mc.content}
      initialReason={mc.original?.change.reason ?? mc.initialReason}
      getPendingReason={() => mutations.record(mc.target)?.change.reason}
      getPendingBusinessValue={() => mc.original?.change.businessValue ?? mutations.record(mc.target)?.change.businessValue ?? mc.getPendingBusinessValue?.()}
      blockedReason={!activeCommand && !mc.original && !fresh.current ? "请先成功刷新签到数据" : undefined}
      getPendingRecovery={() => {
        const original = mutations.record(mc.target);
        if (!original) return undefined;
        return {
          state: mutations.recovery.state(original), expiresAt: original.expiresAt, blockedReason: mutations.retryReason(original),
          query: async () => { await mutations.query(original); }, queryLabel: readLabel(original),
          subscribe: mutations.recovery.subscribe, getRevision: mutations.recovery.getRevision,
        };
      }}
      confirmLabelForValue={mc.confirmLabelForValue}
      confirmLabel={mc.target.startsWith("power:") || mc.target.startsWith("earn:") ? approvalLabel ? "提交审批" : mc.confirmLabel : mc.confirmLabel}
      confirmTone={mc.confirmTone}
      statedBrief={mc.statedBrief}
      coverageLead={mc.coverageLead}
      coverageCheck={mc.coverageCheck}
      reasonPlaceholder={mc.reasonPlaceholder}
      onClose={() => {
        if (confirmation.current !== mc) return;
        setMc(current => current === mc ? null : current);
        if (mc.conflict && !fresh.current) {
          setStale({ ...mc.conflict, reopened: false });
          void reload();
        }
      }}
      onConfirm={async (reason, newValue, businessValue) => {
        try {
          const original = mutations.record(mc.target);
          if (original) await mutations.retry(original);
          else if (mc.original) throw new Error("原操作已处理，请刷新后重新操作。");
          else await mc.run(reason, newValue, businessValue);
          setMc(current => current === mc ? null : current);
        } catch (err) {
          // 直接保存被判定要走审批：换成审批确认，值和理由沿用（H-改走审批）。
          if (err instanceof HApprovalRequired) {
            const change = err.input as H5Change;
            const op = change.target.startsWith("streak:") ? "h5_streak_milestone" : change.target.startsWith("power:") ? "h5_power_up_config" : "h5_earn_milestone";
            setMc(null);
            ctx.openConfirm(hApprovalReconfirm(err, { hasPending: () => !!mutations.record(change.target), onUnknown: () => ctx.closeConfirm?.(), action: change.action, title: mc.title ?? change.name, reason: change.reason,
              change: <Change from={shownReward(change.before)} to={shownReward(change.after)} />, approver: FUND_APPROVER, rights: FUND_APPROVER_RIGHTS, holds: "这一项",
              extra: <Fact k="审批单名称">{`「${findHighOp(op)!.action}」`}</Fact> }));
            return;
          }
          const pending = mutations.record(mc.target);
          if (pending?.replayRejection) {
            setMc(current => current === mc ? null : current);
            toast(displayAdminError(err));
            return;
          }
          // 框还开着就只在框里说，结果未知另有页顶恢复条（VS-107、ST-57）；框已经关了才用轻提示。
          if (confirmation.current !== mc) toast(err instanceof Error ? displayAdminError(err) : "操作失败");
          throw err;
        }
      }}
    />
  );

  // 读取失败后按「重试」：失败块留在原处写「重试中…」，不换成另一块加载占位，焦点不掉到整页（BUG-710）。
  if (loading && !model && !error) return <div className="h5-page">{header}{recovery}<BlockState state="loading" title="正在加载签到数据…" />{confirmModal}{verifiedRelease.dialog}</div>;
  if (error || !model) {
    return (
      <div className="h5-page">
        {header}
        {recovery}
        {staleNotice}
        <BlockState state="error" title="签到数据加载失败" detail={`${error ?? "没有收到数据"} · 读到之前不能修改签到规则和奖励。`} onRetry={() => void refresh()} retrying={loading} afterRetryFocus={H5_FIRST_TITLE} />
        {confirmModal}
        {verifiedRelease.dialog}
      </div>
    );
  }

  const stats = model.stats ?? {};
  const coverage = model.coverage ?? {};
  const rules = model.rules;
  const ruleOf = (key: string) => rules.find((rule) => rule.key === key);
  const baseline = ruleOf("baseline");
  const bonus7 = ruleOf("bonus7");
  const p15 = ruleOf("p15");
  const p2 = ruleOf("p2");
  const coverageRatio = coverage.coverageRatio;
  const coverageKnown = coverageRatio != null && coverageRatio !== "";
  const coverageBad = coverage.reliable === false || coverage.redlineBreached === true;
  const distribution = (model.streakDistribution ?? []).map((item) => ({ day: item.day, count: Number(item.count) }));
  const distributionTotal = distribution.reduce((sum, item) => sum + (Number.isFinite(item.count) ? item.count : 0), 0);
  const topGroup = distribution.reduce<{ day: string; count: number } | null>((best, item) => (!best || item.count > best.count ? item : best), null);
  const weekMsNex = text(stats.weekMsNex, "");
  const weekMsNexAmount = weekMsNex ? amountText(weekMsNex.replace(/\s*UVT\s*$/i, "")) : "—";

  // 签到条：第 1–7 天能领的连签奖励。
  const stripGifts: Record<number, StripMilestone[]> = {};
  for (const milestone of model.streakMilestones) {
    const day = dayNumber(milestone.day);
    if (day !== null && day >= 1 && day <= 7) {
      const view = streakRewardView(milestone.reward, milestone.kind, operatorCopyText);
      (stripGifts[day] ??= []).push({ key: String(milestone.id), text: view.main, legacyName: view.legacyName, kind: String(milestone.kind ?? "").toLowerCase() });
    }
  }
  const legacyCount = model.streakMilestones.filter((milestone) => legacyRewardName(milestone.reward)).length;
  const openTab = (next: Tab) => { setTab(next); tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const multiplierPowerUp = model.powerUps.find((item) => item.effectType === "CHECKIN_MULTIPLIER" && item.businessAvailable !== false);
  const p15Number = Number(p15?.cur);
  const p2Number = Number(p2?.cur);
  const luckyValid = p15 && p2 && p15.cur.trim() !== "" && p2.cur.trim() !== "" && Number.isFinite(p15Number) && Number.isFinite(p2Number) && p15Number >= 0 && p2Number >= 0 && p15Number + p2Number <= 100;
  const plainChance = luckyValid ? Number((100 - p15Number - p2Number).toFixed(6)) : null;

  const conclusion = (() => {
    const coverageText = !coverageKnown
      ? "兑付覆盖率读不到"
      : coverage.reliable === false
        ? "兑付覆盖率数据不可靠，加奖励、提前解锁签到倍率等修改会被拒"
        : coverage.redlineBreached === true
          ? "兑付覆盖率低于红线，加奖励、提前解锁签到倍率等修改会被拒"
          : "兑付覆盖率高于红线";
    // 结论只写状态和下一步（ST-74）：签到人数和签到率在「今日签到」卡里，原操作的条数在页顶恢复条里。
    const summary = [stats.todaySign == null ? "今天签到人数读不到" : undefined, coverageText,
      unknownCount > 0 ? "有修改结果未知，先在页面上方核对" : undefined, pendingCount > 0 ? "有修改在等批准" : undefined].filter(Boolean).join("；");
    return (
      <Conclusion state={unknownCount || coverageBad ? "warn" : "neutral"} icon={CalendarCheck}
        explain={<>
          <p>兑付覆盖率低于红线或不可靠时，要放大奖励的修改会被拒。连签、签到倍率和收益里程碑的相关申请提交和批准时都查，签到规则只在批准时查。徽章和入口类权益改天数立即生效。</p>
          <p>统计读不到时也显示 0，这页暂时分不出「真的是 0」和「没读到」。</p>
        </>}
        action={canAudit ? <Link className="rd-link" href={auditHref} prefetch={false}>去操作记录与审批 →</Link> : undefined}>
        {summary}
      </Conclusion>
    );
  })();

  const ruleRow = (rule: CheckInRule) => {
    const copy = RULE_COPY[rule.key];
    const name = operatorCopyText(rule.name);
    const pending = pendingOf(`rule:${rule.key}`);
    const fixed = !!copy?.fixed;
    const strip = STRIP_RULE_KEYS.has(rule.key);
    const bad = strip && !positiveInteger(text(rule.cur, ""));
    return (
      <ConfigRow key={rule.key} name={name}
        what={copy?.what ?? (rule.sub ? operatorCopyText(rule.sub) : undefined)}
        when={fixed ? undefined : `提交审批，${RULE_APPROVER}批准后生效；批准前仍按现在的值`}
        effect={copy?.effect}
        note={bad ? "App 只发正整数，现在这个值会让用户签到失败；改成正整数。" : undefined}
        value={<span className="h5-value">
          <span className="h5-value-num" data-empty={text(rule.cur, "") === "" && !fixed ? "" : undefined}>{ruleValueText(rule)}</span>
          {fixed && <StatusTag tone="neutral" icon={Lock}>固定</StatusTag>}
          {bad && <StatusTag tone="warn" icon={AlertTriangle} explain="App 只发正整数，现在这个值会让用户签到失败。">不是正整数</StatusTag>}
          {pending && pendingTag(pending.approver, pending.note)}
          {!fixed && <span className="h5-dir">改动都要批准</span>}
        </span>}
        action={!fixed && canRuleWrite ? (describedBy) => (
          <Button size="sm" aria-describedby={describedBy} aria-label={`调整 ${name}`} disabledReason={blocked(`rule:${rule.key}`)} onClick={conflictDraft.register(JSON.stringify(["openRule:1", rule.key]), () => openRule(rule))}>调整</Button>
        ) : undefined} />
    );
  };

  const signRules = rules.filter((rule) => !retiredRule(rule));
  const retiredRules = rules.filter(retiredRule);
  const tickSeconds = model.tickInterval?.seconds;

  const panes: Record<Tab, ReactNode> = {
    rules: (
      <Panel title="签到规则" icon={CalendarCheck} tone="role-4"
        sub={`${signRules.length} 项`}
        explain="每天签到给多少、抽倍率的机会多大。改动都要提交审批，另一位超级管理员批准后才生效；批准前仍按现在的值发。">
        {signRules.length
          ? <ConfigList label="签到规则">{signRules.map(ruleRow)}</ConfigList>
          : <BlockState state="empty" title="还没有签到规则" />}
      </Panel>
    ),
    streak: (
      <Panel title="连签奖励" icon={Gift} tone="role-4"
        sub={`${model.streakMilestones.length} 档 · 用户在 App 领取`}
        explain={<>
          <p>连签到这一天，用户可以在 App 签到页领取这份奖励；领取不是自动的，这页也不代领、不直接发奖。</p>
          <p>改奖励只改之后的领取：还没领的人领到新奖励，已经领过的不补不退。</p>
          <p>数量变多或换成别的资金、转盘票要{FUND_APPROVER}批准；变少、不变、改成徽章立即生效。</p>
        </>}>
        {model.streakMilestones.length
          ? <MilestoneTrack label="连签奖励，按天数先后" nodes={model.streakMilestones.map((milestone) => {
            const pending = pendingOf(`streak:${milestone.id}`);
            const kind = String(milestone.kind ?? "").toLowerCase();
            const view = streakRewardView(milestone.reward, milestone.kind, operatorCopyText);
            return {
              key: String(milestone.id),
              day: milestone.day,
              kind,
              reward: <>{view.main}{view.legacyName && <span className="h5-track-legacy">{`名称 ${view.legacyName}`}</span>}</>,
              tags: <>
                {!view.legacyName && <span className="h5-kind">{rewardKindText(milestone.kind)}</span>}
                {view.legacyName && <StatusTag tone="warn" icon={AlertTriangle} explain="系统存的名称还是旧写法（NEX、积分这类）。领取按系统记的种类和数量，这两项有效时照常能领；App 按种类和数量显示，不显示这个名称。改奖励时写成 UVT、USDT 或转盘票的新写法。">旧名称</StatusTag>}
                {pending && pendingTag(pending.approver, pending.note)}
              </>,
              action: canWrite ? <Button size="sm" icon={<Pencil size={14} aria-hidden />} aria-label={`修改连签 ${milestone.day}奖励`}
                disabledReason={blocked(`streak:${milestone.id}`)} onClick={conflictDraft.register(JSON.stringify(["openStreak:1", milestone.id]), () => openStreak(milestone))}>改奖励</Button> : undefined,
            };
          })} />
          : <BlockState state="empty" title="还没有连签奖励" />}
        <ChartLegend items={[
          { key: "fund", slot: 4, label: "UVT、USDT、转盘票：数量变多要批准" },
          { key: "badge", slot: "other", label: "徽章：只能改文字，立即生效" },
        ]} />
      </Panel>
    ),
    power: (
      <Panel title="成长权益" icon={Sparkles} tone="role-4"
        sub={`${model.powerUps.length} 档 · 用户在 App 激活`}
        explain={<>
          <p>连签到这一天解锁，用户在 App 签到页自己激活；签到加成激活后，之后每天的签到奖励再乘它，断签后失效。</p>
          <p>签到倍率提前解锁或调高要{FUND_APPROVER}批准，推后或调低立即生效。徽章和入口类权益改解锁天数也立即生效。已经激活的权益不收回，改倍率后已激活的人之后也按新倍率。</p>
          <p>指向的业务停用后这一档只读：App 里显示已停用、不能激活，已获得的记录保留。</p>
        </>}>
        {model.powerUps.length
          ? <StepBar label="成长权益，按解锁天数" unit="天" items={model.powerUps.map((powerUp) => {
            const retired = powerUp.businessAvailable === false;
            const unknown = powerUp.businessAvailable == null && (powerUp.downstream === "/wallet/staking" || powerUp.downstream === "/market/genesis");
            const multiplier = powerUp.effectType === "CHECKIN_MULTIPLIER";
            const pending = pendingOf(`power:${powerUp.id}`);
            return {
              key: String(powerUp.id),
              label: operatorCopyText(powerUp.label),
              name: multiplier ? `签到奖励 ×${text(powerUp.note, "—")}` : `前往${rewardDestination(powerUp.downstream)}`,
              value: Number(powerUp.day),
              valueText: countText(powerUp.day),
              secondary: retired ? "用不了，已获得的保留"
                : unknown ? "暂时确认不了能不能用"
                : multiplier ? "激活后生效" : "解锁后可进入",
              mark: retired ? "业务已停用" : unknown ? "状态未知" : pending ? "待审批" : undefined,
              actions: canWrite && !retired
                ? <Button size="sm" icon={<Pencil size={14} aria-hidden />} aria-label={`调整成长奖励 ${operatorCopyText(powerUp.label)}（${powerUp.day} 天）`}
                  disabledReason={blocked(`power:${powerUp.id}`)} onClick={conflictDraft.register(JSON.stringify(["openPowerUp:1", powerUp.id]), () => openPowerUp(powerUp))}>调整</Button>
                : canWrite && retired ? <span className="h5-readonly">只读</span> : undefined,
            };
          })} />
          : <BlockState state="empty" title="还没有成长权益" />}
      </Panel>
    ),
    earn: (
      <Panel title="收益里程碑" icon={Trophy} tone="role-4"
        sub={`${model.earnMilestones.length} 档 · 门槛是累计 USDT 收益`}
        actions={canWrite && model.earnMilestones.length > 0 ? <Button size="sm" icon={<Plus size={14} aria-hidden />} disabledReason={blocked(EARN_CREATE_TARGET)} onClick={() => openEarnCreate()}>新建档位</Button> : undefined}
        explain={<>
          <p>用户累计到账的 USDT 收益满门槛，可以在 App 成就页领取这一档的 UVT 奖励，一次领一档；不是到了就自动发。</p>
          <p>降门槛、加奖励要{FUND_APPROVER}批准；提高门槛、减奖励立即生效。门槛要从小到大，已经达成的不重发、不追发；奖励是 0 的档达成后不发 UVT。</p>
        </>}>
        {model.earnMilestones.length
          ? <StepBar label="收益里程碑，按门槛从小到大" unit="USDT" items={model.earnMilestones.map((milestone) => {
            const pending = pendingOf(`earn:${milestone.key}`);
            return {
              key: milestone.key,
              label: milestone.key,
              name: `奖励 ${amountText(milestone.nex)} UVT`,
              value: Number(milestone.threshold),
              valueText: amountText(milestone.threshold),
              secondary: `近 7 天达成 ${milestone.weekTrigger == null ? "—" : `${countText(milestone.weekTrigger)} 次`}`,
              mark: pending ? "待审批" : undefined,
              actions: canWrite ? <Button size="sm" icon={<Pencil size={14} aria-hidden />} aria-label={`调整收益里程碑 ${milestone.key}`}
                disabledReason={blocked(`earn:${milestone.key}`)} onClick={conflictDraft.register(JSON.stringify(["openEarn:1", milestone.id ?? milestone.key]), () => openEarn(milestone))}>调整</Button> : undefined,
            };
          })} />
          : <BlockState state="empty" title="还没有收益里程碑" detail={canWrite ? "新建一档后，要另一位超级管理员批准才加上。" : undefined}
            onRetry={canWrite && !blocked(EARN_CREATE_TARGET) ? () => openEarnCreate() : undefined} retryLabel="新建档位" />}
      </Panel>
    ),
    idle: (
      <>
        {retiredRules.length > 0 && <Panel title="已停用的设置" icon={CircleSlash} tone="role-other"
          sub={`${retiredRules.length} 项 · 不能再改`}
          explain="这几项已经停用，不影响签到和发奖，也不能再改。这里保留以前存的值，方便核对。">
          <ConfigList label="已停用的设置">
            {retiredRules.map((rule) => {
              const copy = RULE_COPY[rule.key];
              const name = operatorCopyText(rule.name);
              return (
                <ConfigRow key={rule.key} name={name}
                  what={copy?.what ?? (rule.sub ? operatorCopyText(rule.sub) : undefined)}
                  when="已停用，不能再改"
                  note={copy?.effect ?? "不影响签到和发奖。"}
                  value={<span className="h5-value">
                    <span className="h5-value-num">{ruleValueText(rule)}</span>
                    <StatusTag tone="neutral" icon={CircleSlash}>已停用</StatusTag>
                    {pendingOf(`rule:${rule.key}`) && pendingTag(RULE_APPROVER, RULE_PENDING_NOTE)}
                  </span>} />
              );
            })}
          </ConfigList>
        </Panel>}
        <Panel title="目前不生效的参数" icon={CircleSlash} tone="role-other"
          sub="1 项 · 能保存，但不起作用"
          explain="能保存、能读回，但没有任务按它检查，改了不影响收益里程碑。">
          <ConfigList label="目前不生效的参数">
            <ConfigRow name="收益里程碑检查间隔"
              what="原来设计成系统每隔几秒检查谁达到了收益里程碑"
              when="立即保存，马上能读回"
              effect="目前不影响收益里程碑：系统不按这个间隔自动检查，用户在 App 成就页主动领取。"
              note={tickSeconds === 0 ? "现在存的 0 秒不在 1–60 秒内，是以前存下的值。" : undefined}
              value={<span className="h5-value">
                <span className="h5-value-num">{text(model.tickInterval?.value, "—")}</span>
                {tickSeconds === 0 && <StatusTag tone="warn" icon={AlertTriangle} explain="现在存的 0 秒不在 1–60 秒内，是以前存下的值。">不在范围内</StatusTag>}
                <StatusTag tone="neutral" icon={CircleSlash}>目前不影响收益里程碑</StatusTag>
              </span>}
              action={canWrite || canRuleWrite || canWriteTick ? (describedBy) => <Button size="sm" aria-describedby={describedBy} aria-label="调整 收益里程碑检查间隔"
                disabledReason={canWriteTick ? blocked("tick:interval") : "仅超级管理员可调整检查间隔，还要有检查间隔修改权限"} onClick={conflictDraft.register(JSON.stringify(["openTick:1"]), () => openTick())}>调整</Button> : undefined} />
          </ConfigList>
        </Panel>
      </>
    ),
  };

  const tabs: { value: Tab; label: string }[] = [
    { value: "rules", label: "签到规则" },
    { value: "streak", label: "连签奖励" },
    { value: "power", label: "成长权益" },
    { value: "earn", label: "收益里程碑" },
    { value: "idle", label: "目前不生效" },
  ];

  return (
    <div className="h5-page">
      {header}
      {recovery}
      {staleNotice}
      {conclusion}

      <ListBand label="签到概况" items={[
        {
          key: "todaySign", dot: "neutral", label: "今日签到",
          value: stats.todaySign == null ? "—" : countText(stats.todaySign), unit: "人",
          sub: `签到率 ${text(stats.signRate, "—")}`,
          explain: { label: "今日签到说明", content: "今天（业务日期）签到的人数，同一个人一天只算一次。签到率的分母是有连签记录的人，不是注册总人数；读不到时也显示 0。" },
        },
        {
          key: "lucky", dot: "neutral", label: "今天抽中加倍", value: text(stats.lucky15Actual, "—"),
          sub: `其中 2 倍 ${text(stats.lucky2Actual, "—")} · 设置 ${text(stats.lucky15Config, "—")} + ${text(stats.lucky2Config, "—")}`,
          explain: {
            label: "今天抽中加倍说明",
            content: <>
              <p>按今天的签到次数算，不是人数：抽中 1.5 倍及以上的签到占多少，包括抽中 2 倍的；「其中 2 倍」是抽中 2 倍及以上的占比。</p>
              <p>设置里两档不重叠，落在 2 倍的只拿 2 倍。所以「抽中加倍」要和两档设置之和比，「其中 2 倍」和 2 倍那一档比。</p>
            </>,
          },
        },
        {
          key: "weekMs", dot: "neutral", label: "近 7 天收益里程碑",
          value: stats.weekMsTrigger == null ? "—" : countText(stats.weekMsTrigger), unit: "次",
          sub: `奖励 ${weekMsNexAmount} UVT`,
          explain: { label: "近 7 天收益里程碑说明", content: "最近 7 天（往前滚 7 天，不是自然周）达成收益里程碑的记录数和奖励 UVT 合计；不是连签奖励。" },
        },
        {
          key: "coverage", dot: !coverageKnown ? "neutral" : coverageBad ? "danger" : "ok",
          tone: !coverageKnown ? "neutral" : coverageBad ? "danger" : "ok",
          label: "兑付覆盖率",
          value: coverageKnown ? String(coverageRatio) : "—", unit: coverageKnown ? "%" : undefined,
          sub: `红线 ${text(coverage.redlinePct, "—")}%${coverage.reliable === false ? " · 数据不可靠" : ""}`,
          explain: { label: "兑付覆盖率说明", content: "平台能兑付的钱和要付的钱之比。系统检查会让平台多付的修改，例如加奖励、调高概率或倍率、降门槛和提前解锁签到倍率。徽章和入口类权益改解锁天数时直接保存。" },
        },
      ]} />

      <div className="rd-split">
        <Panel title="签到 7 天拿多少" icon={CalendarCheck} tone="role-4"
          sub={`基础 ${ruleValueText(baseline ?? { key: "baseline", name: "", cur: "" })} · 每满 7 天另加 ${ruleValueText(bonus7 ?? { key: "bonus7", name: "", cur: "" })}`}
          explain={<>
            <p>一个用户连签一周，每天签到拿到的 UVT。签到时基础奖励先按幸运倍率乘一次（向下取整），连签每满 7 天那次再加连续7天奖励。</p>
            <p>{multiplierPowerUp ? `连签满 ${multiplierPowerUp.day} 天的人激活签到加成后，整笔再乘 ${text(multiplierPowerUp.note, "—")}。` : "激活签到加成的人，整笔再乘加成倍率。"}</p>
            <p>格子上的礼物是连签到那天能领的连签奖励，要用户在 App 里自己领。</p>
          </>}
          actions={<Button variant="ghost" size="sm" onClick={() => openTab("rules")}>看签到规则</Button>}>
          <div className="h5-strip-block">
            <CheckInStrip
              base={text(baseline?.cur, "—")} baseOk={!baseline || positiveInteger(text(baseline.cur, ""))}
              bonus={text(bonus7?.cur, "—")} bonusOk={!bonus7 || positiveInteger(text(bonus7.cur, ""))}
              milestones={stripGifts} />
            <div className="h5-lucky">
              <span className="h5-lucky-title">每次签到抽倍率</span>
              {luckyValid && plainChance !== null
                ? (() => {
                  const luckySegments = [
                    { key: "x1", label: "不加倍", value: plainChance, slot: "other" as const, text: `不加倍 ${plainChance}%` },
                    { key: "x15", label: "1.5 倍", value: p15Number, slot: 2 as const, text: `1.5 倍 ${p15!.cur}%` },
                    { key: "x2", label: "2 倍", value: p2Number, slot: 4 as const, text: `2 倍 ${p2!.cur}%` },
                  ];
                  const positiveLucky = luckySegments.filter((segment) => segment.value > 0);
                  if (positiveLucky.length === 1) {
                    const only = positiveLucky[0];
                    const sep = /^[A-Za-z0-9]/.test(only.label) ? " " : "";
                    return <p className="rd-dist-sole">{only.key === "x1" ? "全部不加倍" : `全部是${sep}${only.label}`}</p>;
                  }
                  return <SegmentBar label="每次签到抽中各倍率的机会" segments={luckySegments} />;
                })()
                : <p className="h5-note">{p15 && p2 ? "两档概率读不出或合计超过 100%，不画；到「签到规则」核对。" : "没有读到幸运倍率的设置。"}</p>}
            </div>
            {legacyCount > 0 && <Notice tone="warn" actionBelow action={<Button size="sm" variant="ghost" onClick={() => openTab("streak")}>去连签奖励修改</Button>}>
              {`有 ${legacyCount} 档连签奖励的名称还是旧写法（NEX）；App 按种类和数量显示，不显示名称。`}
            </Notice>}
          </div>
        </Panel>

        <Panel title="连签人数分布" icon={BarChart3} tone="role-3"
          sub={distribution.length === 0
            ? `近 7 天补救记录 ${stats.weekRevive == null ? "—" : `${countText(stats.weekRevive)} 条`}`
            : distribution.length === 1
              ? "按连签天数"
              : `${countText(distributionTotal)} 人 · 按连签天数${distribution.length >= 30 ? " · 只列前 30 组" : ""}`}
          explain={<>
            <p>每个有连签记录的人按现在记下的连签天数分组，是此刻的分布，不是流失统计。</p>
            <p>断签的人下次签到才从第 1 天重新算，在那之前还算在原来的天数里；用补救卡也会改天数。最多列 30 组，天数更长的不列。</p>
            <p>近 7 天补救记录是这 7 天里和补救卡有关的权益记录条数，不去重、不等于真的接上连签的人数。</p>
          </>}>
          {distribution.length === 0
            ? <BlockState state="empty" title="还没有人在连签" />
            : distribution.length === 1
              ? <div className="h5-dist">
                <p className="h5-dist-single">{`全部是连签 ${streakDayText(distribution[0].day)}，${countText(Number.isFinite(distribution[0].count) ? distribution[0].count : 0)} 人`}</p>
                <p className="h5-note">{`近 7 天补救记录 ${stats.weekRevive == null ? "—" : `${countText(stats.weekRevive)} 条`}`}</p>
              </div>
              : <div className="h5-dist">
                <ColumnChart label="连签人数分布" height={160} quietTip
                  data={distribution.map((item) => ({ key: item.day, tick: item.day, values: [Number.isFinite(item.count) ? item.count : 0] }))}
                  series={[{ label: "人数", slot: 3 }]} format={(value) => `${countText(value)} 人`} axisFormat={(value) => countText(value)} />
                <ChartReadout
                  label="各连签天数分组人数"
                  items={distribution.map((item) => {
                    const count = Number.isFinite(item.count) ? item.count : 0;
                    return { key: item.day, name: item.day, value: `${countText(count)} 人`, zero: count === 0 };
                  })}
                />
                <p className="h5-note">{topGroup ? `最多的是连签 ${topGroup.day}` : ""}{`${topGroup ? " · " : ""}近 7 天补救记录 ${stats.weekRevive == null ? "—" : `${countText(stats.weekRevive)} 条`}`}</p>
              </div>}
        </Panel>
      </div>

      <div className="h5-rules" ref={tabsRef}>
        <PageTabs label="签到和奖励规则" value={tab} onChange={setTab} ids={tabIds} items={tabs} />
        <div {...tabIds.panel(tab)} className="rd-tab-pane">
          {panes[tab]}
        </div>
      </div>

      {confirmModal}
      {verifiedRelease.dialog}
    </div>
  );
}

export default H5DailyMilestones;
