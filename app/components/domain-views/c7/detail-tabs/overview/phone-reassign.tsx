"use client";

/**
 * 换号确认框（画板 04 ①、⑯、⑰）：概览「账户操作」的「换号」和号码提醒里的「换号」共用这一个。
 * 有号码时不能撤销（旧号码作废，红按钮）；没有号码时只是恢复登录，主按钮、不加「不能撤销」。
 * 号段用完被拒时把 error 传 C7_OVERVIEW_TEXT.rangeExhausted，框不关、确认按钮停用。
 */
import { Change } from "@/app/components/rd";
import { robotReceiptScope } from "@/lib/admin/robots-api";
import { C7Confirm, C7RobotName } from "../../c7-confirm";
import { c7CommandError } from "../../c7-command";
import { overviewCommandMeta, useOverviewWrite, type OverviewDialogProps } from "./dialogs";
import { C7_OVERVIEW_TEXT as T } from "./text";

export function C7PhoneReassignConfirm(props: OverviewDialogProps) {
  const { detail, returnFocus, onClose, writeBlocked } = props;
  const command = useOverviewWrite(props);
  const error = command.error;
  const phone = detail.phoneFull;
  const current = phone ? <span data-mono="">+84 {phone}</span> : <span className="rd-weak">{T.none}</span>;
  return (
    <C7Confirm
      title={`给「${detail.nickname}」换号`}
      irreversible={!!phone}
      impact={phone ? T.reassignImpact : T.reassignImpactNoNumber}
      facts={[
        { label: T.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        { label: T.phone, value: error ? current : <Change from={current} to={T.assignedLater} /> },
      ]}
      confirmLabel={T.reassignConfirm}
      error={error}
      phase={command.phase}
      initialNote={command.initialNote}
      blockedReason={writeBlocked}
      returnFocus={returnFocus}
      onCancel={onClose}
      onConfirm={(note) => {
        void command.submit<"PHONE_REASSIGN">({
          ...overviewCommandMeta(detail, T.reassign), kind: "PHONE_REASSIGN", scope: robotReceiptScope("PHONE_REASSIGN", detail.userId),
          args: { userId: detail.userId, body: { operationNote: note } },
        }, {
          title: T.reassign, writeBlocked, onSuccess: () => command.done("已换号"),
          onRejected: (code, text) => code === "ROBOT_PHONE_RANGE_EXHAUSTED" ? T.rangeExhausted : c7CommandError(code, T.reassign, text),
        });
      }}
    />
  );
}
