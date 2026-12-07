"use client";

/**
 * 调余额抽屉和叠在上面的确认框（画板 05 ①～④、⑧、⑨、⑫；OP-12 多个字段的一件事用抽屉，OP-31 确认框叠在抽屉上，取消回到抽屉、草稿还在）。
 * balanceReady=false：余额没读到（ST-36、OP-128），抽屉里给提示和重试，「调余额」停用，原因写在按钮旁。
 * initialDraft：待确认条「重新确认」带回的草稿（画板 05 ⑫），一打开就按现在的余额校验。
 * 写入做到确认框打开为止，onConfirm 是 TODO(impl-c7cmd)。
 */
import { useRef, useState } from "react";
import { Wallet } from "lucide-react";
import { Button, Change, Drawer, Field, Notice, NumberInput, RadioGroup } from "@/app/components/rd";
import { LeaveDialog, useLeaveGuard } from "@/app/components/domain-views/i-tabs/i5-writes";
import type { RobotAsset, RobotDetail } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";
import { C7_TEXT } from "../../c7-text";
import { FUNDS_TEXT as T, money, type BalanceDirection, type BalanceDraft } from "./text";

const DECIMAL = /^\d+(?:\.\d+)?$/;
const scaleOf = (value: string) => value.split(".")[1]?.length ?? 0;
const toScaled = (value: string, scale: number) => {
  const negative = value.startsWith("-");
  const [int, fraction = ""] = value.replace(/^[+-]/, "").split(".");
  const scaled = BigInt(int + fraction.padEnd(scale, "0"));
  return negative ? -scaled : scaled;
};
/** 余额前后值按十进制字符串算，不经过浮点（TX-20）。 */
function addDecimal(a: string, b: string) {
  const scale = Math.max(scaleOf(a), scaleOf(b));
  const sum = toScaled(a, scale) + toScaled(b, scale);
  const negative = sum < BigInt(0);
  const digits = (negative ? -sum : sum).toString().padStart(scale + 1, "0");
  return `${negative ? "-" : ""}${scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits}`;
}
function compareDecimal(a: string, b: string) {
  const scale = Math.max(scaleOf(a), scaleOf(b));
  const diff = toScaled(a, scale) - toScaled(b, scale);
  return diff < BigInt(0) ? -1 : diff > BigInt(0) ? 1 : 0;
}

const ASSETS: readonly RobotAsset[] = ["USDT", "UVT"];
const DIRECTIONS: readonly BalanceDirection[] = ["INCREASE", "DECREASE", "SET"];

export function BalanceDrawer({ detail, balanceReady, retrying, onRetryBalance, initialDraft, initialConfirm, onClose }: {
  detail: RobotDetail;
  balanceReady: boolean;
  retrying: boolean;
  onRetryBalance: () => void;
  initialDraft?: BalanceDraft;
  initialConfirm?: { error?: C7ConfirmError; phase?: C7ConfirmPhase };
  onClose: () => void;
}) {
  const initial = useRef<BalanceDraft>(initialDraft ?? { asset: "USDT", direction: "INCREASE", amount: "" });
  const [draft, setDraft] = useState<BalanceDraft>(initial.current);
  /** 离开金额框或点过提交才报错（OP-15）；带回的草稿一打开就报。 */
  const [touched, setTouched] = useState(!!initialDraft);
  const [confirm, setConfirm] = useState<{ error?: C7ConfirmError; phase?: C7ConfirmPhase } | null>(initialConfirm ?? null);
  const { asset, direction } = draft;
  const amount = draft.amount.trim();
  const dirty = draft.asset !== initial.current.asset || draft.direction !== initial.current.direction || amount !== initial.current.amount.trim();
  const leaveGuard = useLeaveGuard(dirty, onClose, undefined, undefined, confirm?.phase === "submitting");
  const balance = asset === "USDT" ? detail.usdt : detail.uvt;
  const balanceText = money(balance, asset);
  const invalid = !amount ? undefined
    : !DECIMAL.test(amount) || direction !== "SET" && compareDecimal(amount, "0") <= 0 ? (direction === "SET" ? T.errorNonNegative : T.errorPositive)
    : direction === "DECREASE" && balanceReady && compareDecimal(amount, balance) > 0 ? T.errorOver(balanceText)
    : undefined;
  const fieldError = touched ? invalid : undefined;
  const help = !balanceReady ? undefined : direction === "INCREASE" ? T.helpPositive : direction === "DECREASE" ? T.helpDecrease(balanceText) : T.helpSet(balanceText);
  const after = !DECIMAL.test(amount) ? balance : direction === "SET" ? amount : addDecimal(balance, direction === "DECREASE" ? `-${amount}` : amount);

  const submit = (note: string) => {
    void note;
    // TODO(impl-c7cmd)：adjustRobotBalance(detail.userId, { asset, direction, amount, operationNote: note || undefined }, key)。
    // 成功：toast.success(balanceDoneToast(draft))，setConfirm(null)，onClose()，reload()；重读失败按画板 05 ⑤ 标旧数据。
    // ROBOT_BALANCE_INSUFFICIENT：重读详情，setConfirm({ error: insufficientError(draft, 重读成功没有) })，取消后回到这里按新余额就地报错（画板 05 ③④⑧）。
    // 提交中 phase="submitting"；超时、断网、5xx：phase="unknown"，关掉后由待确认条接着核对（OP-93，对象用 balancePendingObject(draft)）。
  };

  return (
    <>
      <Drawer open onClose={leaveGuard.askClose} onPointerDownOutside={leaveGuard.keepDraftForLeaveLink} busy={confirm?.phase === "submitting"} keepOnControls={dirty} icon={Wallet} title={T.adjust} explain={T.drawerExplain}
        sub={<>{detail.nickname} <span data-mono="">{detail.userNo}</span></>}
        footer={
          <div className="rd-decision">
            <Button variant="secondary" onClick={leaveGuard.askClose}>{C7_TEXT.cancel}</Button>
            <span className="rd-decision-spacer" />
            {!balanceReady && <span className="c7-funds-foot-reason">{T.drawerBlocked}</span>}
            <Button variant="primary"
              aria-disabled={!balanceReady || (touched && !!invalid) || undefined}
              disabledReason={balanceReady && !amount ? T.needAmount : undefined}
              onClick={() => { if (!balanceReady) return; setTouched(true); if (!invalid) setConfirm({}); }}>{T.adjust}</Button>
          </div>
        }>
        {!balanceReady && (
          <Notice tone="warn" title={T.drawerNoticeTitle} action={<Button size="sm" loading={retrying} loadingText="重试中…" onClick={onRetryBalance}>{T.retry}</Button>}>
            {T.drawerNoticeText}
          </Notice>
        )}
        <div className="c7-funds-form">
          <RadioGroup name="c7-funds-asset" legend={T.asset} required value={asset}
            items={ASSETS.map((value) => ({ value, label: value }))}
            onChange={(value) => setDraft({ ...draft, asset: value as RobotAsset })} />
          <RadioGroup name="c7-funds-direction" legend={T.direction} required value={direction}
            items={DIRECTIONS.map((value) => ({ value, label: T.verb[value] }))}
            onChange={(value) => setDraft({ ...draft, direction: value as BalanceDirection })} />
          <Field label={T.amount} required help={fieldError ? undefined : help} error={fieldError}>
            {(control) => (
              <NumberInput {...control} unit={asset} min={0} value={draft.amount}
                onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
                onBlur={() => { if (amount) setTouched(true); }} />
            )}
          </Field>
        </div>
      </Drawer>
      {confirm && (
        <C7Confirm danger title={T.confirmTitle(direction, detail.nickname, asset)} impact={T.impact}
          lead={{ label: T.verb[direction], value: amountDisplay(amount), unit: asset }}
          facts={[
            { label: T.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
            {
              label: T.balanceOf(asset),
              value: !balanceReady ? "—"
                : confirm.error ? balanceText
                : <Change from={amountDisplay(balance)} to={money(after, asset)} />,
            },
          ]}
          confirmLabel={T.confirmLabel[direction]} error={confirm.error} phase={confirm.phase}
          onCancel={() => setConfirm(null)} onConfirm={submit} />
      )}
      <LeaveDialog guard={leaveGuard} />
    </>
  );
}
