"use client";

/**
 * M 域「核实后解除」（OP-93 第 8 条）：按原操作重试被后台拒绝，人核实过原操作的结果后，清掉这个标签页里的记录。
 * M4 常见问答、M1 正式转绑、M5 服务规则和欢迎语共用。原操作的框开着时换成这个框，不叠在上面（PG-38）。
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Button, Check, Fact, Facts, KeepText, Modal } from "@/app/components/rd";
import { useReach } from "@/lib/nav/use-reach";
import { replayRejectedFact } from "@/lib/admin/retry-rejected";
import { businessStamp, businessZone } from "@/lib/admin/business-time";

export type MReleaseTarget = {
  /** 做的是什么，例如「编辑常见问答」。 */
  action: ReactNode;
  /** 对哪一个，例如问题原文、客户。 */
  object: ReactNode;
  createdAt: number;
  /** 后台拒绝重试时的原因码。 */
  rejection?: string;
};

export function useMAuditHref() {
  const reach = useReach();
  return reach("/platform/audit", "platform_a2_read") ? "/platform/audit" : undefined;
}

/** 去操作记录与审批的链接；没有查看权限时不显示（ST-58）。 */
export function MAuditLink() {
  return useMAuditHref() ? <Link className="rd-link" href="/platform/audit" prefetch={false}>到操作记录与审批核对</Link> : null;
}

export function mFocusTarget(...targets: (HTMLElement | null | undefined)[]) {
  return targets.find(target => target?.isConnected && target.getClientRects().length > 0
    && !target.matches(":disabled, [aria-disabled=true]")) ?? null;
}

export function MReleaseModal({ target, where, next, onCancel, onConfirm, returnFocus }: {
  target: MReleaseTarget;
  /** 先到哪里核实，一句话。 */
  where: ReactNode;
  /** 解除后可以去哪继续，一句话；不传时不显示。 */
  next?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  returnFocus?: () => HTMLElement | null;
}) {
  const [checked, setChecked] = useState(false);
  const reason = target.rejection ? replayRejectedFact(target.rejection) : undefined;
  return (
    <Modal title="解除原操作记录" icon={ShieldCheck} onClose={onCancel} returnFocus={returnFocus} footer={<>
      <Button onClick={onCancel}>取消</Button>
      <Button variant="primary" disabledReason={checked ? undefined : "请先勾选「我已核实原操作的结果」"} onClick={onConfirm}>确认解除</Button>
    </>}>
      {/* 和共用解除框（rd ReleaseBody）同一个间距、同一句正文（DT-12、DT-25）。 */}
      <div className="rd-stack">
        <Facts>
          <Fact k="原操作">{target.action}</Fact>
          <Fact k="对象"><span className="m-release-object">{target.object}</span></Fact>
          <Fact k="发出时间">{businessStamp(target.createdAt)}（{businessZone().label}）</Fact>
          {reason && <Fact k="拒绝原因">{reason}</Fact>}
        </Facts>
        <p><KeepText text="先核实原操作的结果再解除。解除只删掉本浏览器标签页里的这条记录：不撤销原操作，不进操作记录，也不算核查结案；重新提交时照常检查。" /></p>
        <p>{where} <MAuditLink /></p>
        {next && <p>{next}</p>}
        <Check label="我已核实原操作的结果" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
      </div>
    </Modal>
  );
}
