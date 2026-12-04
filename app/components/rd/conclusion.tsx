/**
 * Conclusion 一句话结论（CP-90）。看板和报表最上面，先说现状再给数字，通常就是这屏的视觉焦点。
 * 写法看 TX-38：「{对象}：{状态词}，{一个关键数字}」，不超过 30 字。这句话里的数字下面不再重复。
 *
 * <Conclusion state="ok" icon={ShieldCheck} lead hint="建议：正常运营，无需处理。" action={<Button …>刷新</Button>}>
 *   资金安全：正常，可覆盖 <b>267</b> 天
 * </Conclusion>
 * <Conclusion state="danger" strong>资金安全：危险，只够覆盖 <b>4</b> 天</Conclusion>   strong 只给资金告警这类必须最醒目的
 * <Conclusion state="unknown">资金状态：暂时无法判断</Conclusion>
 * <Conclusion state="neutral" icon={ListChecks}>有 3 件事要处理</Conclusion>   有日常待办但没有异常，不上色
 * <Conclusion state="progress" icon={RefreshCw}>评分规则 v3 生效中，120 人正在排队重算</Conclusion>   进行中（VS-20 蓝）：图标按在做的事选，调用方必须给
 *
 * - hint 只写有没有事、该做什么（建议、点哪里）；这句话怎么算、口径、为什么，传 explain 收进句尾的提示图标（DP-06）。
 * - 组件不算结论。状态来自现有阈值和比较方式，页面传进来，不新增算法。
 * - 正常时安静，只有 warn、danger 才上色底（DP-05）。danger 走 role=alert。
 * - state="unknown" 用于读取中、读取失败、没有数据：不下结论，绝不写「正常」（T09、DP-65）。
 *   部分来源失败时只说能确定的，并写缺了哪块。
 * - 排法由 rd.css 按位置定（CP-90、VS-67），页面不传参数：下面紧跟 StatBand 时和汇总带合成一张卡；单独一块的安静结论是 48 高的细条，
 *   说明跟在句子后面；注意、危险的单独结论和带放大关键数字的结论照旧整块；面板、抽屉、弹窗里的不变。
 */
import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, ShieldAlert, type LucideIcon } from "lucide-react";
import { Explain } from "./explain";
import { IconTile } from "./icon-tile";
import type { StateTone } from "./tone";

const STATE: Record<"ok" | "neutral" | "warn" | "danger" | "unknown", { tone: StateTone | "role-other"; icon: LucideIcon }> = {
  ok: { tone: "ok", icon: CheckCircle2 },
  neutral: { tone: "role-other", icon: CheckCircle2 },
  warn: { tone: "warn", icon: AlertTriangle },
  danger: { tone: "danger", icon: ShieldAlert },
  unknown: { tone: "done", icon: CircleHelp },
};

/** 进行中没有默认图标：在做的事各不相同（重算、发送、同步），由调用方给。 */
type ConclusionIcon = { state: "progress"; icon: LucideIcon } | { state: keyof typeof STATE; icon?: LucideIcon };

export function Conclusion({ state, icon, lead, strong, hint, explain, explainTitle = "这句话怎么算", action, children }: ConclusionIcon & { lead?: boolean; strong?: boolean; hint?: ReactNode; explain?: ReactNode; explainTitle?: string; action?: ReactNode; children: ReactNode }) {
  // 进行中和正常一样安静（面板底），只有图标底用进行中蓝（VS-20、VS-23）。
  const tone: StateTone | "role-other" = state === "progress" ? "progress" : STATE[state].tone;
  const tile = state === "progress" ? icon : icon ?? STATE[state].icon;
  return (
    <div className="rd-conclusion" role={state === "danger" ? "alert" : "status"} data-tone={tone} data-lead={lead ? "" : undefined} data-alarm={state === "warn" || state === "danger" ? "" : undefined} data-strong={strong && state === "danger" ? "" : undefined}>
      <IconTile tone={tone} icon={tile} size={36} />
      <div className="rd-conclusion-text">
        {children}
        {explain && <Explain label={explainTitle} content={explain} />}
        {hint && <div className="rd-conclusion-hint">{hint}</div>}
      </div>
      {action && <div className="rd-conclusion-action">{action}</div>}
    </div>
  );
}
