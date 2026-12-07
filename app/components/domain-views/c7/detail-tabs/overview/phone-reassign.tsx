"use client";

/**
 * 换号确认框（画板 04 ①、⑯、⑰）：概览「账户操作」的「换号」和号码提醒里的「换号」共用这一个。
 * 有号码时不能撤销（旧号码作废，红按钮）；没有号码时只是恢复登录，主按钮、不加「不能撤销」。
 * onConfirm 发请求归 impl-c7cmd；号段用完被拒时把 error 传 C7_OVERVIEW_TEXT.rangeExhausted，框不关、确认按钮停用。
 */
import { Change } from "@/app/components/rd";
import type { RobotDetail } from "@/lib/admin/robots-api";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";
import { C7_OVERVIEW_TEXT as T } from "./text";

export function C7PhoneReassignConfirm({ detail, phase, error, returnFocus, onClose }: {
  detail: RobotDetail;
  phase?: C7ConfirmPhase;
  error?: C7ConfirmError;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}) {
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
      blockedReason={error ? <span className="rd-sr-only">{error.title}</span> : undefined}
      error={error}
      phase={phase}
      returnFocus={returnFocus}
      onCancel={onClose}
      onConfirm={(note) => {
        // TODO(impl-c7cmd): reassignRobotPhone(detail.userId, key, { operationNote: note })，成功后 reload()；
        // ROBOT_PHONE_RANGE_EXHAUSTED 传 error={T.rangeExhausted}；结果未知按 OP-93 交给待确认条。
        void note;
      }}
    />
  );
}
