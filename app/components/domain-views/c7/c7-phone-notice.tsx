"use client";

/**
 * 详情页头下面的号码提醒（画板 04 ⑩⑪⑫⑭⑮⑱，PRD 6.3）。外框把它放在待确认条下面、汇总带上面；detail.phoneNotice 为 null 时不显示。
 * - 系统换了新号（AUTO_CHANGED）：注意色。原号码打码 → 新号码（可复制）、更换时间；「关闭提醒」是已读标记，不走确认框（OP-36），
 *   发请求归 impl-c7cmd；没收到结果或失败时就在提醒里报，按钮可以再点，不锁别的操作（PRD 6.3、画板 04 ⑮）。
 * - 没分到新号（NO_NUMBER）：危险色。原号码、收回时间、现在不能登录；「换号」打开和概览同一个换号确认框。
 * - 没有修改权限：两个按钮都不显示，没有号码时说明换成「由有操作权限的运营换号」（⑫⑭）。
 * - writeBlocked 有值：按钮停用，没有号码时说明按实际原因写：待确认的是换号写「先在上方查询原操作」（⑱），别的操作待确认、旧数据各写各的。
 */
import { useRef, useState } from "react";
import { ArrowRight, Copy, TriangleAlert } from "lucide-react";
import { Button, IconButton, Notice } from "@/app/components/rd";
import { ackRobotPhoneNotice, type RobotDetail } from "@/lib/admin/robots-api";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { toast } from "@/lib/store/ui";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import { C7PhoneReassignConfirm } from "./detail-tabs/overview/phone-reassign";
import { c7CanWrite, c7Originals, c7RowLock, isC7Unknown } from "./c7-command";
import { C7_TEXT } from "./c7-text";
import { c7NoticeAckedToast, C7_OVERVIEW_TEXT as T } from "./detail-tabs/overview/text";
import "./c7-phone-notice.css";

/** 关闭提醒的进行状态：没收到结果（超时、断网）和明确失败分开写，都留在提醒里，可以再点。 */
type AckState = "idle" | "sending" | "unknown" | "failed";

export function C7PhoneNotice({ detail, canWrite, writeBlocked, reload }: { detail: RobotDetail; canWrite: boolean; writeBlocked?: string; reload: () => Promise<boolean> }) {
  const sending = useRef(false);
  const [ack, setAck] = useState<AckState>("idle");
  const [reassigning, setReassigning] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const notice = detail.phoneNotice;
  if (!notice) return null;
  const changed = notice.kind === "AUTO_CHANGED";
  const when = <span className="c7-notice-when">{formatBusinessTimeCompact(notice.changedAt)}<span className="c7-notice-k">（{businessZone().label}）</span></span>;

  const acknowledge = async () => {
    if (sending.current || !c7CanWrite() || writeBlocked || c7RowLock(c7Originals(), detail.userId)) return;
    sending.current = true;
    setAck("sending");
    try {
      await ackRobotPhoneNotice(detail.userId);
    } catch (error) {
      if (error instanceof UsersRequestError && usersErrorStatus(error) === 403) announcePermissionDenied({ silent: true });
      setAck(isC7Unknown(error) ? "unknown" : "failed");
      return;
    } finally {
      sending.current = false;
    }
    setAck("idle");
    c7NoticeAckedToast();
    void reload();
  };

  const reassignPending = c7Originals().some((row) => row.kind === "PHONE_REASSIGN" && row.targets.some((target) => target.userId === detail.userId));
  const hint = changed ? T.changedHint : !canWrite ? T.noNumberHintReadOnly : !writeBlocked ? T.noNumberHint
    : reassignPending ? T.noNumberHintLocked : writeBlocked === C7_TEXT.writeLocked ? T.noNumberHintOtherLocked : T.noNumberHintStale;
  const action = canWrite && (changed
    ? <Button variant="secondary" loading={ack === "sending"} loadingText="正在关闭…" disabledReason={writeBlocked} onClick={acknowledge}>{T.ack}</Button>
    : <Button ref={trigger} variant="secondary" disabledReason={writeBlocked} onClick={() => setReassigning(true)}>{T.reassign}</Button>);

  return (
    <>
      <Notice tone={changed ? "warn" : "danger"} title={changed ? T.noticeChanged : T.noticeNoNumber} action={action || undefined}>
        <div className="c7-notice-facts">
          <span className="c7-notice-k">{T.oldPhone}</span>
          <span data-mono="" data-old={changed ? "" : undefined}>+84 {notice.oldPhoneMasked}</span>
          {changed && detail.phoneFull && (
            <>
              <ArrowRight className="c7-notice-arrow" size={14} aria-label="换成" />
              <span className="c7-notice-k">{T.newPhone}</span>
              <CopyPhone value={`+84 ${detail.phoneFull}`} />
            </>
          )}
          <span className="c7-notice-k" data-gap="">{changed ? T.changedAt : T.reclaimedAt}</span>
          {when}
        </div>
        <p className="c7-notice-hint">{hint}</p>
        {changed && (ack === "unknown" || ack === "failed") && (
          <p className="c7-notice-error" role="alert"><TriangleAlert size={14} aria-hidden />{ack === "unknown" ? T.ackUnknown : T.ackFailed}</p>
        )}
      </Notice>
      {reassigning && <C7PhoneReassignConfirm detail={detail} reload={reload} writeBlocked={writeBlocked} returnFocus={() => trigger.current} onClose={() => setReassigning(false)} />}
    </>
  );
}

function CopyPhone({ value }: { value: string }) {
  const copy = () => {
    void navigator.clipboard?.writeText(value).then(() => toast.success(`已复制${T.newPhone}`), () => toast.error(`复制失败，请手动选择${T.newPhone}`));
  };
  return <span className="c7-copy"><span data-mono="">{value}</span><IconButton aria-label={`复制${T.newPhone}`} onClick={copy}><Copy size={16} aria-hidden /></IconButton></span>;
}
