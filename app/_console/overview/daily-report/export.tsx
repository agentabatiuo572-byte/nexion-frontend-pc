"use client";

/**
 * 导出确认框（PRD 5.4，copy ⑩）：写清冻结的这份数据（区间、时区、行数、截至、活动备注、列），填理由后「登记并下载」。
 * 登记、生成 Excel、下载由页面传进来；登记结果未知走 remarks.tsx 的 PendingBar，下载失败走页面提示条的「重新下载」。
 */
import { useState } from "react";
import { Download, TriangleAlert } from "lucide-react";
import { Button, Decision, Fact, Facts, Field, Modal, Notice, Textarea } from "@/app/components/rd";
import { visibleLength } from "./remarks";

/** 点「导出」时冻结的数据的说明（行和数由页面冻结，这里只写给人看的范围）。 */
export type ExportFrozen = {
  from: string; to: string;
  /** 日行数、活动小计行数、备注段数。 */
  days: number; subtotals: number; remarks: number;
  /** 区间里有没算完的日子时的截至时刻「2026-12-07 13:05」。 */
  asOfText?: string;
};

export const EXPORT_COLUMNS = "净入金、总入金（钱包充值、直付购机）、提现本金的金额和笔数，单均，购机支付额（直付、余额）和单数（全额抵扣只计单数），首充人数，各占一列；全平台汇总，不含用户个人信息；文件只下载到你这台电脑";

export function ExportModal({ frozen, zoneLabel, reason, minChars, maxChars = 200, rules, submitting, submitBlocked, rejected, reasonError, onReason, onCancel, onSubmit }: {
  frozen: ExportFrozen;
  zoneLabel: string;
  reason: string;
  /** 理由下限 = max(8, A2 政策最短长度)。 */
  minChars: number;
  maxChars?: number;
  /** 理由规则：加载中不能登记，加载失败框里不给重试（CP-56）。 */
  rules: "ready" | "loading" | "failed";
  submitting?: boolean;
  submitBlocked?: string;
  reasonError?: string;
  /** 登记被拒的原因（已去句号）。 */
  rejected?: string;
  onReason: (reason: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const length = visibleLength(reason);
  const short = Math.max(0, minChars - length);
  // 理由离开字段后（或点过不可点的「登记并下载」后）才在框下写还差几个字（OP-15、OP-22）。
  const [left, setLeft] = useState(false);
  const blocked = submitBlocked ?? reasonError ?? (rules === "loading" ? "正在加载理由规则，稍候即可登记"
    : rules === "failed" ? "理由规则加载失败，暂时无法提交。请关闭弹窗后重试。"
    : short ? `操作理由还差 ${short} 字`
    : length > maxChars ? `操作理由不能超过 ${maxChars} 字` : undefined);
  return (
    <Modal title="导出经营日报" icon={Download} busy={submitting} dirty={reason.length > 0} onClose={onCancel}
      footer={(
        <>
          {rules === "failed" && <p className="dr-rule-fail"><TriangleAlert size={14} aria-hidden />理由规则加载失败，暂时无法提交。请关闭弹窗后重试。</p>}
          <Decision others={<Button variant="ghost" disabled={submitting} onClick={onCancel}>取消</Button>}
            primary={<Button variant="primary" loading={submitting} loadingText="登记中…" disabledReason={blocked} onBlockedClick={() => setLeft(true)} onClick={onSubmit}>登记并下载</Button>} />
        </>
      )}>
      <p className="dr-modal-lead">登记成功后直接下载 Excel，内容按打开本框时页面上的数据生成。</p>
      {rejected && <Notice tone="danger">导出没有登记成功：{rejected}；文件没有下载。</Notice>}
      <Facts>
        <Fact k="文件"><span className="dr-file">经营日报_{frozen.from}_{frozen.to}.xlsx</span></Fact>
        <Fact k="日期范围">{frozen.from} 至 {frozen.to}（{zoneLabel} · 含结束日）</Fact>
        <Fact k="行数">{frozen.days} 天（单次最多 366 天），另有区间合计 1 行{frozen.subtotals ? `、活动小计 ${frozen.subtotals} 行` : ""}</Fact>
        {frozen.asOfText && <Fact k="截至">{frozen.asOfText}（{zoneLabel}）</Fact>}
        <Fact k="活动备注">{frozen.remarks ? `${frozen.remarks} 段，名称和说明合并在「活动备注」列` : "无"}</Fact>
        <Fact k="列">{EXPORT_COLUMNS}</Fact>
      </Facts>
      <Field label="操作理由" required hint={rules === "ready" ? `至少 ${minChars} 字` : undefined} error={reasonError ?? (length > maxChars ? `操作理由不能超过 ${maxChars} 字` : left && rules === "ready" && short ? `操作理由还差 ${short} 字` : undefined)}>
        <Textarea rows={3} disabled={submitting} value={reason} placeholder="写清导出用途和接收人" count={`${length}/${maxChars}`} onBlur={() => setLeft(true)} onChange={(e) => onReason(e.target.value)} />
      </Field>
    </Modal>
  );
}
