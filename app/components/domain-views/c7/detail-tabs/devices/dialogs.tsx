"use client";

/**
 * 「设备」页签的写操作（画板 07 ①～⑦）：发设备抽屉和它的确认框、补历史收益确认框和结果面板、改单台日收益。
 * 发设备、补历史收益不能撤销（PRD 第 6 节操作方式），按 C7Confirm 的 irreversible；发设备抽屉里打开它的按钮不用绿色主按钮（08 DT-20）。
 */
import { useEffect, useRef, useState } from "react";
import { CircleCheck, Server } from "lucide-react";
import { Button, Check, CheckGroup, Drawer, Fact, Facts, Field, Input, Modal, Notice, NumberInput, Select } from "@/app/components/rd";
import { LeaveDialog, useLeaveGuard } from "@/app/components/domain-views/i-tabs/i5-writes";
import { amountDisplay } from "@/lib/format";
import {
  fetchRobotOptions, robotReceiptScope, type Device, type RobotBackfillRequest, type RobotBackfillResult,
  type RobotDailyEarningRequest, type RobotDetail, type RobotGrantDevicesRequest, type RobotOptions,
} from "@/lib/admin/robots-api";
import { c7CommandError, useC7CommandDialog } from "../../c7-command";
import { formatAdminApiError } from "@/lib/admin/error-messages";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";
import { C7_TEXT } from "../../c7-text";
import { toast } from "@/lib/store/ui";
import { C7_DEVICES_TEXT as T } from "./text";

interface DialogProps {
  detail: RobotDetail;
  writeBlocked?: string;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}

type Product = RobotOptions["products"][number];

const robotFact = (detail: RobotDetail) => ({ label: T.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> });

function deviceCommandMeta({ userId, userNo, nickname }: RobotDetail) {
  return { targets: [{ userId, userNo, nickname }], origin: { page: "detail", tab: "devices" } as const };
}

/** 越南业务日（UTC+7）的 YYYY-MM-DD：设备购买日期和补历史收益都按它（PRD 6.3 日期口径）。 */
export const vietnamDay = (timestamp: number) => new Date(timestamp + 7 * 3_600_000).toISOString().slice(0, 10);

/** 设备在表格和标题里的编号：instanceNo，和 E5 显示的设备编号一致（PRD #310）。 */
export const deviceCode = (device: Device) => device.instanceNo;

/** 售价 × 数量：按十进制原文算，不经过浮点（TX-20 不舍入）。 */
function times(price: string, quantity: number) {
  const [int, fraction = ""] = price.split(".");
  const product = BigInt(int + fraction) * BigInt(quantity);
  const digits = product.toString().padStart(fraction.length + 1, "0");
  return fraction ? `${digits.slice(0, -fraction.length)}.${digits.slice(-fraction.length)}` : digits;
}

const isDecimal = (value: string) => /^\d+(\.\d+)?$/.test(value.trim());

/* ───────── 发设备（画板 07 ①②③） ───────── */

interface GrantDraft { skuId: string; quantity: string; purchasedAt: string; settleUpline: boolean }

export function C7GrantDrawer({ detail, slots, writeBlocked, initialDraft, onClose, onDone }: Omit<DialogProps, "returnFocus"> & {
  slots: RobotDetail["slots"];
  initialDraft?: RobotGrantDevicesRequest;
  onDone: () => void;
}) {
  const today = vietnamDay(Date.now());
  const registeredDay = vietnamDay(Date.parse(detail.registeredAt));
  const hasSponsor = !!detail.sponsor;
  const [options, setOptions] = useState<Product[] | null>(null);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [optionsKey, setOptionsKey] = useState(0);
  const initial = useRef<GrantDraft>({
    skuId: initialDraft?.skuId ?? "", quantity: String(initialDraft?.quantity ?? 1),
    purchasedAt: initialDraft?.purchasedAt ?? today, settleUpline: initialDraft?.settleUpline ?? true,
  });
  const [draft, setDraft] = useState<GrantDraft>(initial.current);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const command = useC7CommandDialog(onClose);
  const submitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsFailed(false);
    fetchRobotOptions(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setOptions(result.products);
      if (!initial.current.skuId && result.products[0]) {
        initial.current = { ...initial.current, skuId: result.products[0].skuId };
      }
      setDraft((current) => current.skuId || !result.products[0] ? current : { ...current, skuId: result.products[0].skuId });
    }, () => { if (!controller.signal.aborted) setOptionsFailed(true); });
    return () => controller.abort();
  }, [optionsKey]);

  const set = <K extends keyof GrantDraft>(key: K, value: GrantDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const leave = (key: keyof GrantDraft) => () => setTouched((current) => ({ ...current, [key]: true }));
  const product = options?.find((item) => item.skuId === draft.skuId);
  const quantity = Number(draft.quantity);
  const errors: Partial<Record<keyof GrantDraft, string>> = {};
  if (!product) errors.skuId = T.productPick;
  if (!/^\d+$/.test(draft.quantity) || quantity < 1 || quantity > 20) errors.quantity = T.quantityError;
  if (!draft.purchasedAt) errors.purchasedAt = T.dateEmpty;
  else if (draft.purchasedAt < registeredDay) errors.purchasedAt = T.dateTooEarly(registeredDay);
  else if (draft.purchasedAt > today) errors.purchasedAt = T.dateTooLate(today);
  const shown = (key: keyof GrantDraft) => touched[key] ? errors[key] : undefined;
  const dirty = (!!initial.current.skuId && draft.skuId !== initial.current.skuId)
    || draft.quantity !== initial.current.quantity
    || draft.purchasedAt !== initial.current.purchasedAt
    || draft.settleUpline !== initial.current.settleUpline;
  const leaveGuard = useLeaveGuard(dirty, onClose, undefined, undefined, command.phase === "submitting");
  const free = Math.max(0, slots.cap - slots.used);
  const submit = () => {
    if (Object.keys(errors).length) { setTouched({ skuId: true, quantity: true, purchasedAt: true }); return; }
    setConfirming(true);
  };
  const confirm = (note: string) => {
    if (!product || Object.keys(errors).length) return;
    const { userId } = detail;
    void command.submit<"DEVICES_GRANT">({
      kind: "DEVICES_GRANT", scope: robotReceiptScope("DEVICES_GRANT", userId),
      args: { userId, body: {
        skuId: product.skuId, quantity, purchasedAt: draft.purchasedAt,
        settleUpline: hasSponsor ? draft.settleUpline : undefined, operationNote: note,
      } },
      ...deviceCommandMeta(detail), object: `${T.grant} · ${product.name} × ${quantity}`,
    }, { title: T.grantTitle(detail.nickname), writeBlocked, onSuccess: () => { toast.success(T.grantDone(quantity, product.name)); onDone(); } });
  };

  return (
    <>
      <Drawer open onClose={leaveGuard.askClose} onPointerDownOutside={leaveGuard.keepDraftForLeaveLink} title={T.grant} icon={Server} tone="role-other" busy={command.phase === "submitting"} keepOnControls={dirty}
        sub={<>{detail.nickname} <span data-mono="">{detail.userNo}</span></>}
        footer={(
          <div className="rd-decision">
            <Button variant="secondary" onClick={leaveGuard.askClose}>{C7_TEXT.cancel}</Button>
            <span className="rd-decision-spacer" />
            <Button ref={submitRef} variant="danger-outline" disabledReason={writeBlocked ?? (optionsFailed ? T.productFailed : options ? undefined : T.productLoading)} onClick={submit}>{T.grant}</Button>
          </div>
        )}>
        <div className="c7-devices-form">
          {free === 0
            ? <Notice tone="neutral">{T.slotsFull(slots.used, slots.cap)}</Notice>
            : quantity > free && !errors.quantity && <Notice tone="neutral">{T.slotsPartial(free, quantity - free)}</Notice>}
          <Field label={T.product} required error={shown("skuId") ?? (optionsFailed ? <>{T.productFailed} <button type="button" className="rd-inline-retry" onClick={() => setOptionsKey((key) => key + 1)}>重试</button></> : undefined)}
            help={product ? T.productHelp(amountDisplay(product.priceUsdt), amountDisplay(product.dailyUsdt), amountDisplay(product.dailyUvt), product.phoneDevice) : undefined}>
            <Select aria-label={T.product} required value={draft.skuId} disabled={!options} placeholder={options ? T.productPick : T.productLoading}
              onChange={(value) => set("skuId", value)}
              options={(options ?? []).map((item) => ({ value: item.skuId, label: item.name }))} />
          </Field>
          <Field label={T.quantity} required error={shown("quantity")} help={shown("quantity") ? undefined : T.quantityRange}>
            <NumberInput aria-label={T.quantity} unit={T.unitTai} min={1} max={20} step={1} value={draft.quantity}
              onChange={(event) => set("quantity", event.target.value)} onBlur={leave("quantity")} />
          </Field>
          <Field label={T.date} required hint={T.dateHint} error={shown("purchasedAt")} help={shown("purchasedAt") ? undefined : T.dateRule(registeredDay, today)}>
            <Input type="date" min={registeredDay} max={today} value={draft.purchasedAt}
              onChange={(event) => set("purchasedAt", event.target.value)} onBlur={leave("purchasedAt")} />
          </Field>
          <CheckGroup legend={T.settle}>
            <Check label={T.settleUpline} checked={hasSponsor && draft.settleUpline} disabled={!hasSponsor}
              help={hasSponsor ? T.settleHelp : T.noSponsor} onChange={(event) => set("settleUpline", event.target.checked)} />
          </CheckGroup>
        </div>
      </Drawer>
      {confirming && product && (
        <C7GrantConfirm detail={detail} product={product} quantity={quantity} purchasedAt={draft.purchasedAt}
          settleUpline={hasSponsor && draft.settleUpline} fullSlots={free === 0} phase={command.phase} error={command.error}
          writeBlocked={writeBlocked} initialNote={initialDraft?.operationNote}
          returnFocus={() => submitRef.current} onClose={() => { command.clear(); setConfirming(false); }} onConfirm={confirm} />
      )}
      <LeaveDialog guard={leaveGuard} />
    </>
  );
}

function C7GrantConfirm({ detail, product, quantity, purchasedAt, settleUpline, fullSlots, phase, error, returnFocus, onClose, writeBlocked, initialNote, onConfirm }: DialogProps & {
  product: Product; quantity: number; purchasedAt: string; settleUpline: boolean; fullSlots: boolean;
  phase: C7ConfirmPhase; error?: C7ConfirmError; initialNote?: string; onConfirm: (note: string) => void;
}) {
  const price = amountDisplay(product.priceUsdt);
  const settle = !detail.sponsor ? T.settleNone : settleUpline ? T.settleYes(detail.sponsor.nickname) : T.settleNo;
  return (
    <C7Confirm title={T.grantTitle(detail.nickname)} irreversible impact={fullSlots ? T.grantImpactFull : T.grantImpactSlots}
      facts={[
        robotFact(detail),
        { label: T.product, value: `${product.name} × ${quantity}` },
        { label: T.orderAmount, value: <>{amountDisplay(times(product.priceUsdt, quantity))} USDT<span className="c7-devices-fact-sub">{T.orderAmountSub(price, quantity)}</span></> },
        { label: T.defaultDaily, value: `${amountDisplay(product.dailyUsdt)} USDT + ${amountDisplay(product.dailyUvt)} UVT` },
        { label: T.date, value: T.dateValue(purchasedAt) },
        { label: T.settleUpline, value: settle },
      ]}
      confirmLabel={T.grantConfirm} phase={phase} error={error} returnFocus={returnFocus} onCancel={onClose}
      initialNote={initialNote} blockedReason={writeBlocked} onConfirm={onConfirm} />
  );
}

/* ───────── 补历史收益（画板 07 ④⑤） ───────── */

export function C7BackfillConfirm({ detail, running, returnFocus, writeBlocked, initialDraft, onClose, onDone, onRefresh }: DialogProps & {
  running: number; initialDraft?: RobotBackfillRequest;
  onDone: (result: RobotBackfillResult) => void; onRefresh: () => Promise<boolean>;
}) {
  const command = useC7CommandDialog(onClose);
  const [days, setDays] = useState(String(initialDraft?.days ?? 30));
  const [left, setLeft] = useState(false);
  const value = Number(days);
  const problem = /^\d+$/.test(days) && value >= 1 && value <= 90 ? undefined : T.daysError;
  return (
    <C7Confirm title={T.backfillTitle(detail.nickname)} irreversible impact={T.backfillImpact}
      facts={[
        robotFact(detail),
        { label: T.backfillDays, value: T.backfillDaysValue(problem ? "—" : days) },
        { label: T.title, value: T.backfillDevices(running) },
      ]}
      confirmLabel={T.backfillConfirm} blockedReason={writeBlocked ?? (problem ? <span className="rd-sr-only">{problem}</span> : undefined)}
      phase={command.phase} error={command.error} initialNote={initialDraft?.operationNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        if (problem) return;
        const { userId, nickname } = detail;
        const title = T.backfillTitle(nickname);
        void command.submit<"EARNINGS_BACKFILL">({
          kind: "EARNINGS_BACKFILL", scope: robotReceiptScope("EARNINGS_BACKFILL", userId),
          args: { userId, body: { days: value, operationNote: note } },
          ...deviceCommandMeta(detail), object: `${T.backfill} · ${T.backfillDaysValue(days)}`,
        }, {
          title, writeBlocked, onSuccess: onDone,
          onRejected: async (code, message) => {
            const refreshed = await onRefresh();
            const line = T.backfillRejected(message ?? formatAdminApiError(code, "", "write"), value);
            return c7CommandError(code, title, refreshed ? line : `${line} ${C7_TEXT.staleBlocked}。`);
          },
        });
      }}>
      <Field label={T.daysField} required error={left ? problem : undefined} help={left && problem ? undefined : T.daysRange}>
        <NumberInput aria-label={T.daysField} unit={T.unitDay} min={1} max={90} step={1} value={days}
          onChange={(event) => setDays(event.target.value)} onBlur={() => setLeft(true)} />
      </Field>
    </C7Confirm>
  );
}

/** 补历史收益完成（画板 07 ⑤）：成定局的结果面板，写清补了几天、跳过几天、补了多少、上级拿了多少。 */
export function C7BackfillResult({ result, onClose }: { result: RobotBackfillResult; onClose: () => void }) {
  const referral = Number(result.referralUsdt) === 0 && Number(result.referralUvt) === 0
    ? T.referralNone : T.referral(amountDisplay(result.referralUsdt), amountDisplay(result.referralUvt));
  return (
    <Modal title={T.resultTitle} icon={CircleCheck} onClose={onClose}
      footer={<Button variant="primary" onClick={onClose}>{T.gotIt}</Button>}>
      <p className="c7-devices-result-line">{T.resultNoPush}</p>
      <Facts>
        <Fact k={T.credited} lead unit={T.unitDay}>{String(result.creditedDays)}</Fact>
        <Fact k={T.skipped}>{`${result.skippedDays} ${T.unitDay}`}</Fact>
        <Fact k={T.toBalance}>{`${amountDisplay(result.usdt)} USDT · ${amountDisplay(result.uvt)} UVT`}</Fact>
        <Fact k={T.toSponsor}>{referral}</Fact>
      </Facts>
    </Modal>
  );
}

/* ───────── 改单台日收益（画板 07 ⑥⑦） ───────── */

export function C7DailyEarningConfirm({ detail, device, returnFocus, writeBlocked, initialDraft, onClose, onDone }: DialogProps & {
  device: Device; initialDraft?: RobotDailyEarningRequest; onDone: () => void;
}) {
  const command = useC7CommandDialog(onClose);
  // 两个值一起改：预填现在的值，只改一项时另一项不用重打（OP-19 管单值输入，见报告）。
  const [usdt, setUsdt] = useState(initialDraft?.dailyUsdt ?? amountDisplay(device.dailyUsdt).replace(/,/g, ""));
  const [uvt, setUvt] = useState(initialDraft?.dailyUvt ?? amountDisplay(device.dailyUvt).replace(/,/g, ""));
  const [left, setLeft] = useState<Record<string, boolean>>({});
  const usdtProblem = isDecimal(usdt) ? undefined : T.dailyError("USDT");
  const uvtProblem = isDecimal(uvt) ? undefined : T.dailyError("UVT");
  const same = !usdtProblem && !uvtProblem
    && amountDisplay(usdt) === amountDisplay(device.dailyUsdt) && amountDisplay(uvt) === amountDisplay(device.dailyUvt);
  const blocked = usdtProblem || uvtProblem;
  return (
    <C7Confirm adjust title={T.dailyTitle(deviceCode(device))} impact={T.dailyImpact}
      facts={[robotFact(detail), { label: T.colDevice, value: `${device.productName} · ${deviceCode(device)}` }]}
      confirmLabel={T.dailyConfirm}
      blockedReason={writeBlocked ?? (same ? T.dailySame : blocked ? <span className="rd-sr-only">{blocked}</span> : undefined)}
      phase={command.phase} error={command.error} initialNote={initialDraft?.operationNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        if (blocked || same) return;
        const { deviceId } = device;
        const title = T.dailyTitle(deviceCode(device));
        void command.submit<"DEVICE_DAILY_EARNING">({
          kind: "DEVICE_DAILY_EARNING", scope: robotReceiptScope("DEVICE_DAILY_EARNING", deviceId),
          args: { deviceId, body: { dailyUsdt: usdt.trim(), dailyUvt: uvt.trim(), operationNote: note } },
          ...deviceCommandMeta(detail), object: title,
        }, { title, writeBlocked, onSuccess: () => { toast.success(T.dailyDone(deviceCode(device))); onDone(); } });
      }}>
      <div className="c7-devices-pair">
        <Field label={T.dailyUsdt} required error={left.usdt ? usdtProblem : undefined} help={left.usdt && usdtProblem ? undefined : T.dailyNow(amountDisplay(device.dailyUsdt), "USDT")}>
          <NumberInput aria-label={T.dailyUsdt} unit="USDT" min={0} value={usdt} onChange={(event) => setUsdt(event.target.value)} onBlur={() => setLeft((current) => ({ ...current, usdt: true }))} />
        </Field>
        <Field label={T.dailyUvt} required error={left.uvt ? uvtProblem : undefined} help={left.uvt && uvtProblem ? undefined : T.dailyNow(amountDisplay(device.dailyUvt), "UVT")}>
          <NumberInput aria-label={T.dailyUvt} unit="UVT" min={0} value={uvt} onChange={(event) => setUvt(event.target.value)} onBlur={() => setLeft((current) => ({ ...current, uvt: true }))} />
        </Field>
      </div>
    </C7Confirm>
  );
}
