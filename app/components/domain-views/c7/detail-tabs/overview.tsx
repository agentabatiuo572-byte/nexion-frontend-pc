"use client";

/**
 * 机器人详情 ·「概览」页签（画板 04 ①②～⑧⑪⑱，13 ①②）：左边「资料」，右边「账户操作」，两块等宽并排（DT-27）。
 * 数据和动作从 useC7Detail() 取；没有修改权限时写按钮整个不显示、「账户操作」不留操作列（OP-124、OP-125）；
 * writeBlocked 有值时（有结果未知待核对，OP-93 第 2 条）按钮停用，原因在「账户操作」标题行常显一次（OP-126）。
 * 每个写操作只做到确认框（overview/dialogs.tsx、overview/phone-reassign.tsx），发请求归 impl-c7cmd。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Button, Fact, Facts, Panel, StatusTag, Table, Td, Th, Tr } from "@/app/components/rd";
import { INTERFACE_LANGUAGES } from "@/lib/admin/robots-api";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { useC7Detail } from "../c7-detail-context";
import { C7Avatar, C7AvatarConfirm, C7KickConfirm, C7PasswordConfirm, C7ProfileDrawer, C7StatusConfirm } from "./overview/dialogs";
import { C7PhoneReassignConfirm } from "./overview/phone-reassign";
import { C7_OVERVIEW_TEXT as T, C7_TAG_LABEL } from "./overview/text";
import "./overview.css";

type Dialog = "profile" | "avatar" | "login" | "pin" | "kick" | "reassign" | "status";

export function C7OverviewTab() {
  const { detail, canWrite, writeBlocked, readBlocked, reload, recovery, clearRecovery } = useC7Detail();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const original = recovery?.original;
  const restoredDialog: Dialog | undefined = original?.kind === "PROFILE" ? "profile"
    : original?.kind === "AVATAR" ? "avatar"
    : original?.kind === "PASSWORDS" ? (original.args.password === "loginPassword" ? "login" : "pin")
    : original?.kind === "SESSIONS_REVOKE" ? "kick"
    : original?.kind === "PHONE_REASSIGN" ? "reassign"
    : original?.kind === "STATUS" ? "status" : undefined;
  useEffect(() => {
    if (restoredDialog) setDialog(restoredDialog);
  }, [restoredDialog, original?.commandKey]);
  const open = (next: Dialog) => (event: { currentTarget: HTMLElement }) => {
    if (!canWrite || writeBlocked) return;
    trigger.current = event.currentTarget;
    clearRecovery();
    setDialog(next);
  };
  const close = () => { setDialog(null); clearRecovery(); };
  const shared = { detail, writeBlocked: recovery?.mode === "retry" ? readBlocked : writeBlocked, reload, recovery, returnFocus: () => trigger.current, onClose: close };

  const action = (label: string, next: Dialog) => canWrite && (
    <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open(next)}>{label}</Button>
  );
  const language = INTERFACE_LANGUAGES.find((item) => item.code === detail.language)?.zhName ?? detail.language;
  const enabled = detail.status === "ENABLED";
  const rows: { label: string; now: ReactNode; action: ReactNode }[] = [
    { label: T.loginPassword, now: T.isSet, action: action(T.resetLogin, "login") },
    { label: T.paymentPin, now: T.isSet, action: action(T.resetPin, "pin") },
    { label: T.sessions, now: "—", action: action(T.kick, "kick") },
    { label: T.phone, now: detail.phoneFull ? <span data-mono="">+84 {detail.phoneFull}</span> : <span className="rd-weak">{T.none}</span>, action: action(T.reassign, "reassign") },
    {
      label: T.status,
      now: enabled ? <StatusTag tone="neutral" icon={CircleCheck}>{T.enabled}</StatusTag> : <StatusTag tone="warn" icon={TriangleAlert}>{T.disabled}</StatusTag>,
      action: action(enabled ? T.disable : T.enable, "status"),
    },
  ];

  return (
    <div className="c7-overview" data-readonly={canWrite ? undefined : ""}>
      <Panel title={T.profile} actions={canWrite && <>
        <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open("avatar")}>{T.changeAvatar}</Button>
        <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open("profile")}>{T.editProfile}</Button>
      </>}>
        <Facts>
          <Fact k={T.avatar}><C7Avatar url={detail.avatarUrl} nickname={detail.nickname} /></Fact>
          <Fact k={T.nickname}>{detail.nickname}</Fact>
          <Fact k={T.language}>{language}</Fact>
          <Fact k={T.tags}>{detail.tags.length ? detail.tags.map((tag) => C7_TAG_LABEL[tag]).join("、") : "—"}</Fact>
          <Fact k={T.remark}>{detail.remark?.trim() ? <span className="c7-overview-remark">{detail.remark}</span> : "—"}</Fact>
          <Fact k={T.registeredAt}>{formatBusinessTimeCompact(detail.registeredAt)}<span className="c7-overview-zone">（{businessZone().label}）</span></Fact>
        </Facts>
      </Panel>
      <Panel title={canWrite ? T.account : T.accountReadOnly} flush explain={canWrite ? T.accountExplain : undefined}
        actions={canWrite && writeBlocked && <span className="c7-overview-locked">{writeBlocked}</span>}>
        <Table label={canWrite ? T.account : T.accountReadOnly}>
          <thead>
            <tr>
              <Th>项目</Th>
              <Th>现在</Th>
              {canWrite && <Th align="right">操作</Th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Tr key={row.label}>
                <Td>{row.label}</Td>
                <Td>{row.now}</Td>
                {canWrite && <Td align="right">{row.action}</Td>}
              </Tr>
            ))}
          </tbody>
        </Table>
      </Panel>

      {canWrite && dialog === "profile" && <C7ProfileDrawer key={original?.commandKey} {...shared} />}
      {canWrite && dialog === "avatar" && <C7AvatarConfirm {...shared} />}
      {canWrite && (dialog === "login" || dialog === "pin") && <C7PasswordConfirm key={original?.commandKey} kind={dialog} {...shared} />}
      {canWrite && dialog === "kick" && <C7KickConfirm {...shared} />}
      {canWrite && dialog === "reassign" && <C7PhoneReassignConfirm {...shared} />}
      {canWrite && dialog === "status" && <C7StatusConfirm {...shared} />}
    </div>
  );
}
