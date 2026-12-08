"use client";

/**
 * C7Confirm：机器人管理所有写操作的确认框（02 OP-41～OP-47、OP-81，06 VS-100～VS-107，画板 04、05、09、12、13、16 的确认框）。
 * 用 rd 的 Modal，排法和共用确认框同一组类（rd-confirm-alert、rd-operation-impact、rd-confirm-facts、rd-reason-field），页面不调字号和颜色。
 *
 * <C7Confirm
 *   title="扣减「演示-胡志明 V5」的 UVT"           // 动作加对象（VS-101）
 *   danger                                          // 直接动钱或不能撤销：红底图标、红按钮（VS-25）
 *   irreversible                                    // 加「不能撤销」标签，并按 danger 处理（VS-106）
 *   impact="App 账单里记为其他类，不显示操作备注；不计入兑付覆盖率。"   // 后果一两句
 *   lead={{ label: "扣减", value: "500", unit: "UVT" }}                // 关键数字，每框最多一个（VS-102）
 *   facts={[{ label: "机器人", value: <C7RobotName … /> }, { label: "UVT 余额", value: <Change from="3,250.75" to="2,750.75 UVT" /> }]}
 *   confirmLabel="确认扣减"
 *   blockedReason="先填新支付密码"                   // 框里还没填完、没改动：按钮不可点，原因放在按钮提示里（OP-126）
 *   error={{ title: "没有扣减", text: "余额不够扣 3,000 UVT，余额已刷新。取消后改小金额再提交。" }}  // 业务拒绝：留在框里可改（OP-81）
 *   phase="submitting" | "unknown"                   // 提交中全部锁定（OP-33）；结果未知冻结（OP-81、OP-93）
 *   onCancel={…} onConfirm={(note) => …}            // note 是选填的操作备注，原样交给接口的 operationNote
 * >{要填的业务字段（children），放在事实和备注之间（OP-42）}</C7Confirm>
 *
 * - 生效标签默认「立即生效」（EX-19：C7 写操作单人直接生效）；不改线上的传 effect 覆盖。
 * - error.tone：提交被拒写 danger（默认，读屏 alert）；「刚被别人处理过」这类写 warn（VS-107）。error.action 放「刷新列表」这类下一步；error.final 让确认按钮停用（再提交也是同一个拒绝）。
 * - phase="unknown"：框顶写结果未知，输入冻结，确认不可点；「取消」换成「关闭」，关掉后由待确认条接着核对。
 * - 操作备注按 OP-21 数可见字；最多 200 字，超过的输不进去。
 */
import { useState, type ReactNode } from "react";
import { ShieldCheck, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { Button, Fact, Facts, IrreversibleTag, Modal, Notice, StatusTag } from "@/app/components/rd";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { C7_NOTE_MAX, C7_TEXT } from "./c7-text";
import "./c7.css";

export type C7ConfirmPhase = "idle" | "submitting" | "unknown";

export interface C7ConfirmError {
  /** 一句结果：「没有扣减」「没有退回」。 */
  title: ReactNode;
  /** 原因和下一步。 */
  text: ReactNode;
  tone?: "danger" | "warn";
  /** 下一步按钮，比如「刷新列表」「去机器人待处理 →」。 */
  action?: ReactNode;
  /** 再提交只会得到同一个拒绝（如「刚被别人处理过」）：确认按钮停用，原因就是这条错误（OP-126）。 */
  final?: boolean;
  /** 拒绝里已经生效的那部分（补历史收益被拒前已入账的天数和金额）：排在错误提示下面，自己一块，不进红色提示（VS-72、VS-107、DP-03）。 */
  detail?: ReactNode;
}

export interface C7ConfirmFact {
  label: string;
  value: ReactNode;
  /** 名称不过术语解释（AutoGloss）：页面上就这么叫的词，比如团队页的「直推」，不换成词典里的说法。 */
  plain?: boolean;
}

export interface C7ConfirmProps {
  title: ReactNode;
  impact?: ReactNode;
  danger?: boolean;
  /** 改一个值（改资料、设等级、绑定地址这类）：标题前用滑杆图标，确认一件事用默认盾牌（VS-101）。 */
  adjust?: boolean;
  irreversible?: boolean;
  effect?: ReactNode;
  lead?: { label: string; value: string; unit?: ReactNode };
  facts?: readonly C7ConfirmFact[];
  children?: ReactNode;
  confirmLabel: string;
  blockedReason?: ReactNode;
  error?: C7ConfirmError;
  phase?: C7ConfirmPhase;
  /** 不收操作备注的框传 false（只有极少数，比如解除不发请求的框）。 */
  withNote?: boolean;
  initialNote?: string;
  returnFocus?: () => HTMLElement | null;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}

export function C7Confirm({
  title, impact, danger = false, adjust = false, irreversible = false, effect, lead, facts = [], children, confirmLabel, blockedReason, error,
  phase = "idle", withNote = true, initialNote = "", returnFocus, onCancel, onConfirm,
}: C7ConfirmProps) {
  const [note, setNote] = useState(initialNote);
  const red = danger || irreversible;
  const submitting = phase === "submitting";
  const unknown = phase === "unknown";
  const frozen = submitting || unknown;
  const hint = unknown ? C7_TEXT.writeLocked : undefined;
  return (
    <Modal
      className="rd-confirm"
      title={title}
      icon={red ? TriangleAlert : adjust ? SlidersHorizontal : ShieldCheck}
      tone={red ? "danger" : "neutral"}
      sub={<>{effect ?? <StatusTag tone="progress" filled>{C7_TEXT.effectNow}</StatusTag>}{irreversible && <IrreversibleTag />}</>}
      busy={submitting}
      returnFocus={returnFocus}
      onClose={onCancel}
      footer={<>
        {hint && <span className="c7-confirm-hint">{hint}</span>}
        <Button variant="secondary" disabled={submitting} onClick={onCancel}>{unknown ? "关闭" : C7_TEXT.cancel}</Button>
        <Button
          variant={red ? "danger" : "primary"}
          loading={submitting}
          loadingText="提交中…"
          disabledReason={unknown || error?.final ? undefined : blockedReason}
          aria-disabled={unknown || error?.final || undefined}
          onClick={() => { if (!unknown && !blockedReason && !error?.final && !submitting) onConfirm(note); }}
        >{confirmLabel}</Button>
      </>}
    >
      <fieldset className="rd-contents" style={{ display: "contents" }} disabled={frozen}>
        {unknown
          ? <div className="rd-confirm-alert"><Notice tone="warn" title={C7_TEXT.unknownTag}>{C7_TEXT.unknownLine}</Notice></div>
          : error && <><div className="rd-confirm-alert"><Notice tone={error.tone ?? "danger"} title={error.title} action={error.action}>{error.text}</Notice></div>{error.detail}</>}
        {impact && <div className="rd-operation-brief"><p className="rd-operation-impact">{impact}</p></div>}
        {(lead || facts.length > 0) && (
          <div className="rd-confirm-facts">
            <Facts>
              {lead && <Fact k={lead.label} lead unit={lead.unit}>{lead.value}</Fact>}
              {facts.map((fact) => fact.plain
                ? <div key={fact.label} className="rd-fact"><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
                : <Fact key={fact.label} k={fact.label}>{fact.value}</Fact>)}
            </Facts>
          </div>
        )}
        {children}
        {withNote && (
          <div className="field rd-reason-field">
            <label htmlFor="c7-confirm-note">{C7_TEXT.noteLabel}<span className="rd-form-hint">{C7_TEXT.noteOptional}</span></label>
            <div className="rd-reason-box">
              <textarea id="c7-confirm-note" className="rd-input rd-textarea" rows={2} maxLength={C7_NOTE_MAX}
                placeholder={C7_TEXT.notePlaceholder} value={note} onChange={(event) => setNote(event.target.value)} />
              <span className="rd-reason-count" aria-hidden>{visibleReasonLength(note)}/{C7_NOTE_MAX}</span>
            </div>
          </div>
        )}
      </fieldset>
    </Modal>
  );
}

/** 确认框和待确认条里「机器人」一行的值：昵称正文、用户编码等宽弱字（画板 04 ①、05 ②）。 */
export function C7RobotName({ nickname, userNo }: { nickname: string; userNo: string }) {
  return <>{nickname} <span data-mono="" className="rd-weak">{userNo}</span></>;
}
