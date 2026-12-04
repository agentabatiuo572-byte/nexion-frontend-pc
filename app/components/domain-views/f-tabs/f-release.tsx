"use client";

import { useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Button, Modal, Notice, ReleaseBody, useReleaseCheck } from "@/app/components/rd";
import { displayAdminError } from "@/lib/admin/error-messages";

export const RELEASE_EXPLAIN = "按原操作重试已被拒绝。请先核实原操作的结果。解除只清本浏览器标签页的记录，不重发，也不进操作记录。";

/** 和 ReleaseModal 同一个框，多了等结果：解除失败写在框里、框不关（OP-81、VS-107），解除成功关框后才轻提示。 */
export function FReleaseButton({ label, onRelease, toast }: { label: ReactNode; onRelease: () => Promise<unknown>; toast: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const check = useReleaseCheck(open);
  const close = () => { setOpen(false); setError(""); };
  const confirm = () => {
    setBusy(true);
    setError("");
    void onRelease()
      .then(() => { close(); toast("已解除原操作记录"); }, (cause) => setError(displayAdminError(cause)))
      .finally(() => setBusy(false));
  };
  return <>
    <Button size="sm" onClick={() => setOpen(true)}>核实后解除</Button>
    {open && <Modal title="解除原操作记录" icon={ShieldCheck} busy={busy} dirty={check.verified} onClose={close} footer={<>
      <Button disabled={busy} onClick={close}>取消</Button>
      <Button variant="primary" loading={busy} disabledReason={check.reason} onClick={confirm}>确认解除</Button>
    </>}>
      <ReleaseBody label={label} explain={RELEASE_EXPLAIN}>
        {error && <Notice tone="danger">{error}</Notice>}
        {check.check}
      </ReleaseBody>
    </Modal>}
  </>;
}

/** 查询原操作查到的审批单已经结束：轻提示写状态和后果（和设备域原申请同一组说法）。 */
export function fProposalEndText(status: "approved" | "rejected" | "withdrawn" | "expired") {
  return {
    approved: "原审批单已批准：批准后按原内容执行；结果以重新读取的当前值为准。",
    rejected: "原审批单已驳回：原内容没有生效；需要时重新提交。",
    withdrawn: "原审批单已撤回：原内容没有生效。",
    expired: "原审批单已过期：过期没人处理，原内容没有生效；需要时重新提交。",
  }[status];
}

/** 直接保存的原操作查到可结案的回执、记录解除后的一句（和资金页解除提示同一组说法）。 */
export function fDirectSettledText(status: string) {
  return status === "CONFIRMED_REJECTED" ? "核查确认是后台拒绝，记录已解除；不等于没有执行，要重做请按现在的状态重新发起。"
    : status === "CONFIRMED_NOT_EXECUTED" ? "核查确认没有执行，记录已解除，可以重新发起。"
      : status === "CONFIRMED_SUCCEEDED" ? "核查确认已执行，记录已解除，不要再做一次。" : "原操作已执行，记录已解除，不要再做一次。";
}

/** 审批单建过、这次没查到进度。 */
export const F_PROPOSAL_CREATED_LINE = "审批单已建，进度没查到；只查询，不会再建。";
