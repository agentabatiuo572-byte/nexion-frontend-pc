"use client";

/**
 * 机器人详情 ·「提现」页签下半部分（画板 10 ①、16 ①～⑤）：预绑提现地址和越南银行卡，两块等宽并排（DT-27）。
 * 地址一行一个网络，网络来自 fetchRobotOptions().payoutNetworks（只限 App 现在显示的网络，PRD 第 4 节）。
 * 有审核中的提现在用时「替换」停用，原因常显在表格下面一行（OP-126、OP-127，VS-105：窄的操作列里放不下）。
 * 写入：做到 C7Confirm 打开为止，onConfirm 是 TODO(impl-c7cmd)。
 */
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Copy, SlidersHorizontal } from "lucide-react";
import { BlockState, Button, Change, Drawer, Fact, Facts, Field, IconButton, Input, ListTime, Panel, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { LeaveDialog, useLeaveGuard } from "@/app/components/domain-views/i-tabs/i5-writes";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { RobotDetail, RobotOptions, RobotPayoutAccounts, RobotPayoutNetwork } from "@/lib/admin/robots-api";
import { toast } from "@/lib/store/ui";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";
import { C7StateCard } from "../../c7-shell-parts";
import { C7_PENDING_PATH, C7_TEXT } from "../../c7-text";

/** 画板 10、16 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
export const C7_PAYOUT_TEXT = {
  addressTitle: "预绑提现地址",
  addressExplain: "每个网络绑一个地址，重设就是替换；只限 App 现在显示的网络。绑好立即能用，不受 24 小时冻结；有审核中的提现在用时不能替换。",
  addressFailTitle: "预绑提现地址加载失败", // （加）
  failDetail: "服务暂时不可用，请稍后重试。",
  notSet: "未配置",
  replace: "替换",
  bind: "绑定",
  addressInUse: (network: string) => `${network} 有审核中的提现在用，不能替换。`,
  bindAddressTitle: (nickname: string, network: string) => `给「${nickname}」绑定 ${network} 地址`,
  replaceAddressTitle: (nickname: string, network: string) => `替换「${nickname}」的 ${network} 地址`,
  bindAddressImpact: "立即可用，不受 24 小时冻结；App 提现时可以选这个地址。",
  replaceAddressImpact: "立即可用；旧地址不能再选。",
  addressField: "地址",
  newAddressField: "新地址",
  addressHelp: "以 0x 开头的 42 位地址",
  addressError: "要填以 0x 开头的 42 位地址", // （加）填错时顶替范围那一行（VS-103）
  addressEmpty: "先填地址", // （加）确认按钮停用的原因
  addressSame: "和现在的地址一样", // （加）
  confirmBind: "确认绑定",
  confirmReplace: "确认替换",
  notReplaced: "没有替换",
  addressInUseRejected: (network: string) => `${network} 有审核中的提现在用，不能替换。先处理那笔提现。`,
  toPending: "去机器人待处理 →",
  cardTitle: "越南银行卡",
  cardFailTitle: "越南银行卡加载失败", // （加）
  cardEmptyTitle: "还没有预绑银行卡",
  cardEmptyDetail: "绑定后立即可用，App 提现时可以选这张卡。",
  bindCard: "绑定银行卡",
  replaceCard: "替换银行卡",
  cardInUse: "有审核中的银行卡提现，不能替换。",
  cardInUseRejected: "有审核中的银行卡提现，不能替换。先处理那笔提现。", // （加）替换被拒时，照地址那一句
  accountName: "户名",
  accountNameHelp: "和银行卡上的一致",
  accountNameError: "填户名", // （加）
  accountNo: "卡号",
  accountNoHelp: "只填户名和卡号，不用选银行。",
  accountNoError: "要填 8–24 位数字的卡号", // （加）范围按后端校验
  cardSame: "户名和卡号都没改", // （加）
  effectiveAt: "生效时间",
  bindCardDrawer: "绑定越南银行卡",
  replaceCardDrawer: "替换越南银行卡", // （加）
  bindCardTitle: (nickname: string) => `给「${nickname}」绑定越南银行卡`,
  replaceCardTitle: (nickname: string) => `替换「${nickname}」的越南银行卡`, // （加）
  bindCardImpact: "立即可用，不受 24 小时冻结；App 里只显示卡号后 4 位。",
  replaceCardImpact: "立即可用；旧卡不能再选；App 里只显示卡号后 4 位。", // （加）
  doneAddress: "已保存提现地址", // （加）成功提示
  doneCard: "已保存银行卡", // （加）成功提示
} as const;
const T = C7_PAYOUT_TEXT;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** 地址按 TX-29 写前 6 位…后 4 位，全文给悬停和复制。 */
const shortAddress = (address: string) => address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
const digitsOf = (value: string) => value.replace(/\s+/g, "");
const cardNo = (value: string) => digitsOf(value).replace(/(\d{4})(?=\d)/g, "$1 ");

function CopyValue({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <span className="c7-withdrawals-copy">
      {children}
      <IconButton aria-label={`复制${label}`} onClick={() => void navigator.clipboard?.writeText(value).then(() => toast.success(`已复制${label}`), () => toast.error(`复制失败，请手动选择${label}`))}>
        <Copy size={14} aria-hidden />
      </IconButton>
    </span>
  );
}

type Read<T> = T | "error" | null;

export function C7PayoutPanels({ detail, canWrite, writeBlocked, options, accounts, loading, onRetry, onReload }: {
  detail: RobotDetail;
  canWrite: boolean;
  writeBlocked?: string;
  options: Read<RobotOptions>;
  accounts: Read<RobotPayoutAccounts>;
  loading: boolean;
  onRetry: () => void;
  onReload: () => void;
}) {
  const [dialog, setDialog] = useState<{ kind: "address"; network: RobotPayoutNetwork } | { kind: "card" } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const open = (next: NonNullable<typeof dialog>) => (event: { currentTarget: HTMLElement }) => { trigger.current = event.currentTarget; setDialog(next); };
  const close = () => setDialog(null);

  const ready = options && options !== "error" && accounts && accounts !== "error" ? { options, accounts } : null;
  const card = accounts && accounts !== "error" ? accounts.bankCard : null;
  const addressRows = ready ? ready.options.payoutNetworks.map((network) => ({ network, bound: ready.accounts.addresses.find((item) => item.network === network) ?? null })) : [];
  const busyRows = addressRows.filter((row) => row.bound?.inUse);

  return (
    <div className="c7-withdrawals-split">
      <Panel title={T.addressTitle} explain={T.addressExplain} sub={businessZone().label} flush>
        {options === "error" || accounts === "error" ? (
          <BlockState state="error" title={T.addressFailTitle} detail={T.failDetail} onRetry={onRetry} retrying={loading} />
        ) : (
          <>
            <Table label={T.addressTitle}>
              <thead><tr>
                <Th>网络</Th>
                <Th>地址</Th>
                <Th>{T.effectiveAt}</Th>
                {canWrite && <Th align="right">操作</Th>}
              </tr></thead>
              <tbody>
                {!ready ? <TableLoading columns={canWrite ? 4 : 3} rows={2} /> : addressRows.map(({ network, bound }) => (
                  <Tr key={network}>
                    <Td><span className="c7-withdrawals-nowrap">{network}</span></Td>
                    <Td>{bound
                      ? <CopyValue label="地址" value={bound.address}><span data-mono="" title={bound.address}>{shortAddress(bound.address)}</span></CopyValue>
                      : <span className="rd-weak">{T.notSet}</span>}</Td>
                    <Td>{bound ? <ListTime value={bound.effectiveAt} /> : "—"}</Td>
                    {canWrite && (
                      <Td align="right">
                        <Button size="sm" variant="secondary" disabledReason={bound?.inUse ? T.addressInUse(network) : writeBlocked}
                          onClick={open({ kind: "address", network })}>{bound ? T.replace : T.bind}</Button>
                      </Td>
                    )}
                  </Tr>
                ))}
              </tbody>
            </Table>
            {canWrite && busyRows.map((row) => <p key={row.network} className="c7-withdrawals-why">{T.addressInUse(row.network)}</p>)}
          </>
        )}
      </Panel>

      <Panel title={T.cardTitle} sub={card ? businessZone().label : undefined}
        actions={canWrite && card && (
          <Button size="sm" variant="secondary" disabledReason={card.inUse ? T.cardInUse : writeBlocked} onClick={open({ kind: "card" })}>{T.replaceCard}</Button>
        )}>
        {accounts === "error" ? (
          <BlockState state="error" title={T.cardFailTitle} detail={T.failDetail} onRetry={onRetry} retrying={loading} />
        ) : accounts === null ? (
          <BlockState state="loading" title="正在加载…" />
        ) : card ? (
          <>
            <Facts>
              <Fact k={T.accountName}>{card.accountName}</Fact>
              {/* 银行卡只显示脱敏尾号、不给复制（TX-30），写法同操作记录。 */}
              <Fact k={T.accountNo}>{`尾号 ${digitsOf(card.accountNo).slice(-4)}`}</Fact>
              <Fact k={T.effectiveAt}>{formatBusinessTimeCompact(card.effectiveAt)}</Fact>
            </Facts>
            {canWrite && card.inUse && <p className="c7-withdrawals-why">{T.cardInUse}</p>}
          </>
        ) : (
          <C7StateCard title={T.cardEmptyTitle} detail={T.cardEmptyDetail}
            actions={canWrite && <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open({ kind: "card" })}>{T.bindCard}</Button>} />
        )}
      </Panel>

      {dialog?.kind === "address" && ready && (
        <C7AddressConfirm detail={detail} network={dialog.network}
          current={ready.accounts.addresses.find((item) => item.network === dialog.network)?.address ?? null}
          returnFocus={() => trigger.current} onClose={close} onDone={() => { close(); onReload(); }} />
      )}
      {dialog?.kind === "card" && (
        <C7BankCardDrawer detail={detail} current={card} onClose={close} onDone={() => { close(); onReload(); }} />
      )}
    </div>
  );
}

/** 「有审核中的提现在用」被后台拒（ROBOT_PAYOUT_ACCOUNT_IN_USE，画板 16 ③）：框不关，填的保留，确认停用，下一步去待处理。 */
export function c7PayoutInUseError(text: string): C7ConfirmError {
  return {
    title: T.notReplaced,
    text,
    final: true,
    action: <Link className="rd-btn" data-variant="secondary" data-size="sm" href={C7_PENDING_PATH} prefetch={false}><span className="rd-btn-face">{T.toPending}</span></Link>,
  };
}

/** 绑定或替换一个网络的地址（画板 16 ①②③）：改一个值，在确认框里直接填，网络是只读事实（OP-19、OP-42）。 */
function C7AddressConfirm({ detail, network, current, returnFocus, onClose, onDone }: {
  detail: RobotDetail;
  network: RobotPayoutNetwork;
  current: string | null;
  returnFocus: () => HTMLElement | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const [state, setState] = useState<{ error?: C7ConfirmError; phase?: C7ConfirmPhase }>({});
  const address = value.trim();
  const valid = ADDRESS.test(address);
  const same = valid && current !== null && address.toLowerCase() === current.toLowerCase();
  const blockedReason = !address ? T.addressEmpty : !valid ? T.addressError : same ? T.addressSame : undefined;
  const replacing = current !== null;

  const submit = (note: string) => {
    void note;
    void onDone;
    // TODO(impl-c7cmd)：putRobotPayoutAddress(detail.userId, network, { address, operationNote }, key)。
    // 成功：toast.success(T.doneAddress)，onDone()（重读预绑地址）。
    // ROBOT_PAYOUT_ACCOUNT_IN_USE：setState({ error: c7PayoutInUseError(T.addressInUseRejected(network)) })；填的地址保留。
    // ROBOT_PAYOUT_ACCOUNT_INVALID：setTouched(true)，错误写在字段下。提交中、结果未知走 phase。
  };
  void setState;

  return (
    <C7Confirm adjust
      title={replacing ? T.replaceAddressTitle(detail.nickname, network) : T.bindAddressTitle(detail.nickname, network)}
      impact={replacing ? T.replaceAddressImpact : T.bindAddressImpact}
      facts={[
        { label: "机器人", value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        { label: "网络", value: network },
        {
          label: "地址",
          value: valid && !same
            ? <Change from={current ? <span data-mono="">{shortAddress(current)}</span> : T.notSet} to={<span data-mono="">{shortAddress(address)}</span>} />
            : current ? <span data-mono="">{shortAddress(current)}</span> : T.notSet,
        },
      ]}
      confirmLabel={replacing ? T.confirmReplace : T.confirmBind}
      blockedReason={blockedReason}
      error={state.error} phase={state.phase}
      returnFocus={returnFocus} onCancel={onClose} onConfirm={submit}>
      <Field label={replacing ? T.newAddressField : T.addressField} required
        help={T.addressHelp} error={touched && address && !valid ? T.addressError : undefined}>
        <Input className="c7-withdrawals-mono" value={value} spellCheck={false} autoComplete="off" maxLength={64}
          onChange={(event) => setValue(event.target.value)} onBlur={() => setTouched(true)} />
      </Field>
    </C7Confirm>
  );
}

/** 绑定或替换越南银行卡（画板 16 ④⑤）：两个字段用抽屉，点「绑定银行卡」在抽屉上叠确认框，取消回到抽屉，填的还在（OP-12、OP-31）。 */
function C7BankCardDrawer({ detail, current, onClose, onDone }: {
  detail: RobotDetail;
  current: RobotPayoutAccounts["bankCard"];
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [touched, setTouched] = useState({ name: false, number: false });
  const [confirming, setConfirming] = useState<{ error?: C7ConfirmError; phase?: C7ConfirmPhase } | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const replacing = current !== null;
  const accountName = name.trim();
  const digits = digitsOf(number);
  const errors = {
    name: accountName ? undefined : T.accountNameError,
    number: /^\d{8,24}$/.test(digits) ? undefined : T.accountNoError,
  };
  const same = replacing && accountName === current.accountName && digits === digitsOf(current.accountNo);
  const dirty = !!(name || number);
  const leaveGuard = useLeaveGuard(dirty, onClose, undefined, undefined, confirming?.phase === "submitting");
  const save = () => {
    if (errors.name || errors.number) { setTouched({ name: true, number: true }); return; }
    setConfirming({});
  };
  const submit = (note: string) => {
    void note;
    void onDone;
    // TODO(impl-c7cmd)：putRobotBankCard(detail.userId, { accountName, accountNo: digits, operationNote }, key)。
    // 成功：toast.success(T.doneCard)，onDone()（关抽屉、重读银行卡）。
    // ROBOT_PAYOUT_ACCOUNT_IN_USE：setConfirming({ error: c7PayoutInUseError(T.cardInUseRejected) })。提交中、结果未知走 phase。
  };

  return (
    <>
      <Drawer open onClose={leaveGuard.askClose} onPointerDownOutside={leaveGuard.keepDraftForLeaveLink} title={replacing ? T.replaceCardDrawer : T.bindCardDrawer} icon={SlidersHorizontal} tone="role-other"
        busy={confirming?.phase === "submitting"} keepOnControls={dirty}
        sub={<>{detail.nickname} <span data-mono="">{detail.userNo}</span></>}
        footer={(
          <div className="rd-decision">
            <Button variant="secondary" onClick={leaveGuard.askClose}>{C7_TEXT.cancel}</Button>
            <span className="rd-decision-spacer" />
            <Button ref={saveRef} variant="primary" disabledReason={same ? T.cardSame : undefined} onClick={save}>{replacing ? T.replaceCard : T.bindCard}</Button>
          </div>
        )}>
        <div className="c7-withdrawals-form">
          <Field label={T.accountName} required help={T.accountNameHelp} error={touched.name ? errors.name : undefined}>
            <Input value={name} maxLength={64} autoComplete="off" onChange={(event) => setName(event.target.value)} onBlur={() => setTouched((now) => ({ ...now, name: true }))} />
          </Field>
          <Field label={T.accountNo} required help={T.accountNoHelp} error={touched.number ? errors.number : undefined}>
            <Input className="c7-withdrawals-mono" inputMode="numeric" value={number} maxLength={32} autoComplete="off" onChange={(event) => setNumber(event.target.value)} onBlur={() => setTouched((now) => ({ ...now, number: true }))} />
          </Field>
        </div>
      </Drawer>
      {confirming && (
        <C7Confirm adjust
          title={replacing ? T.replaceCardTitle(detail.nickname) : T.bindCardTitle(detail.nickname)}
          impact={replacing ? T.replaceCardImpact : T.bindCardImpact}
          facts={[
            { label: "机器人", value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
            { label: T.accountName, value: <Change from={current ? current.accountName : T.notSet} to={accountName} /> },
            { label: T.accountNo, value: <Change from={current ? <span data-mono="">{`尾号 ${digitsOf(current.accountNo).slice(-4)}`}</span> : T.notSet} to={<span data-mono="">{cardNo(digits)}</span>} /> },
          ]}
          confirmLabel={replacing ? T.confirmReplace : T.confirmBind}
          error={confirming.error} phase={confirming.phase}
          returnFocus={() => saveRef.current} onCancel={() => setConfirming(null)} onConfirm={submit} />
      )}
      <LeaveDialog guard={leaveGuard} />
    </>
  );
}
