"use client";

import { useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Button, Check, Fact, Facts, KeepText, Modal, Notice, StatusTag } from "@/app/components/rd";
import { businessStamp, businessZone } from "@/lib/admin/business-time";
import { displayAdminError } from "@/lib/admin/error-messages";
import type { FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { RETRY_REJECTED_STATUS } from "@/lib/admin/retry-rejected";

/** 恢复行的标签：重试被明确拒绝、原操作结果还没核实。 */
export const rejectedTag = () => <StatusTag tone={RETRY_REJECTED_STATUS.tone}>{RETRY_REJECTED_STATUS.label}</StatusTag>;
/** 共用恢复面板的行：被拒绝、又没查到回执时写「重试被拒绝」；查到回执或查询失败时照查到的写。 */
export const replayRejectedStatus = (rejected: boolean, outcome?: FundInvestigationOutcome) =>
  rejected && !(outcome && ("error" in outcome || outcome.receipt)) ? RETRY_REJECTED_STATUS : undefined;

type Release = {
  operation: ReactNode;
  basisText?: string;
  expiredNotFound?: boolean;
  /** J3 报表：文件模式和申请不符、没有交付，核实后解除（不是重试被拒）。 */
  maskingConflict?: boolean;
  canReadAudit?: boolean;
  /** 对象和改动；操作名里已经写了对象时不传。 */
  target?: ReactNode;
  /** target 那一行的名称，默认「对象」；操作名里已有对象、这里只写改了什么时传「改动」。 */
  targetLabel?: string;
  createdAt: number;
  getSnapshot: () => string | undefined;
  /** 返回 pending 时，由调用方在读回和交接完成后解除、反馈。 */
  release: () => boolean | void | "pending";
};

/** 恢复行上的「核实后解除」：和「查询原操作」排在一起、放最后，行操作用次要小号（CP-28）。 */
export function VerifiedReleaseButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return <Button size="sm" disabled={disabled} onClick={onClick}>核实后解除</Button>;
}

/** 重试被明确拒绝后的本地人工解除（OP-93 第 8 条）：写清是哪一条，勾选已核实才能确认；不发请求。解除没成功写在框里、框不关，成功关框后才轻提示（OP-81、VS-107）。 */
export function useVerifiedRelease(toast: (message: string, kind?: "success" | "warn") => void) {
  const [current, setCurrent] = useState<(Release & { snapshot: string }) | null>(null);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState("");
  const close = () => { setCurrent(null); setError(""); };
  const changed = () => toast("这条记录刚有变化，没有解除，请看最新状态。", "warn");
  /** 框开着时记录变了：框里说清（橙黄，是「刚被别人改过」不是失败，VS-107），确认解除停用，关框后在页面上看最新状态。 */
  const STALE = "这条记录刚有变化，没有解除。关掉这个框，看最新状态后再处理。";
  const footer = current && <>
    <Button onClick={close}>取消</Button>
    <Button variant="primary" disabledReason={error === STALE ? "记录刚有变化，请关掉这个框看最新状态" : verified ? undefined : "请先勾选「我已核实原操作的结果」"} onClick={() => {
      setError("");
      try {
        if (current.snapshot !== current.getSnapshot()) { setError(STALE); return; }
        const released = current.release();
        if (released === false) { setError(STALE); return; }
        close();
        if (released !== "pending") toast("已解除这条记录。", "success");
      } catch (cause) { setError(displayAdminError(cause)); }
    }}>确认解除</Button>
  </>;
  const body = current && <div className="rd-stack">
    <Facts>
      <Fact k="原操作">{current.operation}</Fact>
      {current.target && <Fact k={current.targetLabel ?? "对象"}>{current.target}</Fact>}
      <Fact k="发出时间">{`${businessStamp(current.createdAt)}（${businessZone().label}）`}</Fact>
    </Facts>
    <p><KeepText text={current.basisText ?? `${current.maskingConflict ? "文件模式和申请不符，系统没有交付这份文件" : current.expiredNotFound ? "原申请已超过 24 小时，按原操作编号没有查到审批单" : "重试被拒绝不等于原操作没生效"}，${current.canReadAudit === false ? "请有审批查看权限的人核对。" : "可以到操作记录与审批核对。"}`} /></p>
    <p><KeepText text="先核实原操作的结果再解除。解除只删掉本浏览器标签页里的这条记录：不撤销原操作，不进操作记录，也不算核查结案；重新提交时照常检查。" /></p>
    {error && <Notice tone={error === STALE ? "warn" : "danger"}><KeepText text={error} /></Notice>}
    <Check label="我已核实原操作的结果" checked={verified} onChange={(event) => setVerified(event.target.checked)} />
  </div>;
  return {
    ask: (next: Release) => {
      const snapshot = next.getSnapshot();
      if (snapshot === undefined) { changed(); return; }
      setVerified(false);
      setCurrent({ ...next, snapshot });
    },
    dialog: current && <Modal title="解除原操作记录" icon={ShieldCheck} dirty={verified} onClose={close} footer={footer}>{body}</Modal>,
    /** 宿主框里同框换成这块内容（PG-38），不另开弹窗：宿主换标题、用这里的底栏，×、Esc 调 cancel，焦点由宿主交接。 */
    inline: current && { verified, body, footer, cancel: close },
  };
}
