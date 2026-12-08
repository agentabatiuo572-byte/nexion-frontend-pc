"use client";

/**
 * 机器人详情 ·「提现」页签下半部分（画板 10 ①、16 ①～⑤）：预绑提现地址和越南银行卡，两块等宽并排（DT-27）。
 * 地址一行一个网络，网络来自 fetchRobotOptions().payoutNetworks（只限 App 现在显示的网络，PRD 第 4 节）。
 * 有审核中的提现在用时「替换」停用，原因常显在表格下面一行（OP-126、OP-127，VS-105：窄的操作列里放不下）。
 */
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Copy, SlidersHorizontal } from "lucide-react";
import { BlockState, Button, Change, Drawer, Fact, Facts, Field, IconButton, Input, ListTime, Notice, Panel, SearchSelect, Table, TableLoading, Td, Th, Tr, type SearchOption } from "@/app/components/rd";
import { LeaveDialog, useLeaveGuard } from "@/app/components/domain-views/i-tabs/i5-writes";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import {
  robotReceiptScope, type RobotBank, type RobotBankCardRequest, type RobotDetail, type RobotOptions, type RobotPayoutAccounts,
  type RobotPayoutAddressRequest, type RobotPayoutNetwork,
} from "@/lib/admin/robots-api";
import { toast } from "@/lib/store/ui";
import { c7CommandError, useC7CommandDialog } from "../../c7-command";
import { C7Confirm, C7RobotName, type C7ConfirmError } from "../../c7-confirm";
import { useC7Detail } from "../../c7-detail-context";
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
  confirmSelectBank: "确认保存",
  notReplaced: "没有替换",
  addressInUseRejected: (network: string) => `${network} 有审核中的提现在用，不能替换。先处理那笔提现。`,
  toPending: "去机器人待处理 →",
  cardTitle: "越南银行卡",
  cardFailTitle: "越南银行卡加载失败", // （加）
  bankDirectoryFailTitle: "开户银行列表加载失败",
  bankDirectoryFailReason: "开户银行列表加载失败，重试后才能绑定或替换",
  cardEmptyTitle: "还没有预绑银行卡",
  cardEmptyDetail: "绑定后立即可用，App 提现时可以选这张卡。",
  bindCard: "绑定银行卡",
  replaceCard: "替换银行卡",
  selectBank: "选择开户银行",
  cardInUse: "有审核中的银行卡提现，不能替换。",
  cardInUseRejected: "有审核中的银行卡提现，不能替换。先处理那笔提现。", // （加）替换被拒时，照地址那一句
  accountName: "户名",
  accountNameHelp: "和银行卡上的一致",
  accountNameHelpBank: "和银行卡上的一致，自动转成大写、去掉声调",
  accountNameError: "填户名", // （加）
  accountNo: "卡号",
  accountNoHelp: "只填户名和卡号，不用选银行。",
  accountNoHelpBank: "8–24 位数字",
  accountNoError: "要填 8–24 位数字的卡号", // （加）范围按后端校验
  bank: "开户银行",
  bankPlaceholder: "搜索银行名称或简称",
  bankEmpty: "没有找到这家银行",
  bankMissing: "未选银行",
  cardSame: "户名和卡号都没改", // （加）
  bankCardSame: "银行、户名和卡号都没改",
  bankRequired: "先选开户银行",
  normalizedAccountNameError: "户名须为 2–100 个英文字母或空格",
  bankOnlyNameInvalid: "当前户名转不成银行登记格式（只能是英文字母和空格），不能只补开户银行。请关闭后用「替换银行卡」重新填写户名和卡号。",
  effectiveAt: "生效时间",
  bindCardDrawer: "绑定越南银行卡",
  replaceCardDrawer: "替换越南银行卡", // （加）
  selectBankDrawer: "选择开户银行",
  bindCardTitle: (nickname: string) => `给「${nickname}」绑定越南银行卡`,
  replaceCardTitle: (nickname: string) => `替换「${nickname}」的越南银行卡`, // （加）
  selectBankTitle: (nickname: string) => `给「${nickname}」选择开户银行`,
  bindCardImpact: "立即可用，不受 24 小时冻结；App 里只显示卡号后 4 位。",
  replaceCardImpact: "立即可用；旧卡不能再选；App 里只显示卡号后 4 位。", // （加）
  replaceBankOnlyImpact: (bankName: string) => `立即可用；卡号不变，开户银行改为 ${bankName}；App 里只显示卡号后 4 位。`,
  doneAddress: "已保存提现地址", // （加）成功提示
  doneCard: "已保存银行卡", // （加）成功提示
  retry: "重试", // （加）重读预绑账户失败时重试
  addressReloadFail: "最新预绑提现地址没读到，重试成功后才能继续。", // （加）C7-19
  cardReloadFail: "最新预绑银行卡没读到，重试成功后才能继续。", // （加）C7-19
} as const;
const T = C7_PAYOUT_TEXT;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** 地址按 TX-29 写前 6 位…后 4 位，全文给悬停和复制。 */
const shortAddress = (address: string) => address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
const digitsOf = (value: string) => value.replace(/\s+/g, "");
const normalizeAccountName = (value: string) => value.normalize("NFD")
  .replace(/\p{M}/gu, "").replace(/[đĐ]/g, "D").toUpperCase().replace(/\s+/g, " ").trim();
const foldBankSearch = (value: string) => value.normalize("NFD")
  .replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase().trim();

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
type BankCardReadFailure = { title: string; detail: string; blockedReason: string };
type PayoutDialog = { kind: "address"; network: RobotPayoutNetwork } | { kind: "card"; bankOnly?: true };
type PayoutTrigger = { currentTarget: HTMLElement };

export function useC7PayoutDialog({ canWrite, card, banks, cardBlocked }: {
  canWrite: boolean;
  card: RobotPayoutAccounts["bankCard"];
  banks?: readonly RobotBank[] | null;
  cardBlocked?: string;
}) {
  const [dialog, setDialog] = useState<PayoutDialog | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const open = (next: PayoutDialog) => (event: PayoutTrigger) => {
    trigger.current = event.currentTarget;
    setDialog(next);
  };
  const bankOnlyAvailable = canWrite && !!card && !!banks?.length && !card.bankCode?.trim();
  const bankOnlyBlockedReason = bankOnlyAvailable ? cardBlocked : undefined;
  const openBankOnly = (event: PayoutTrigger) => {
    if (bankOnlyAvailable && !bankOnlyBlockedReason) open({ kind: "card", bankOnly: true })(event);
  };
  const currentCardSummary = card ? {
    accountName: card.accountName,
    accountNoTail: digitsOf(card.accountNo).slice(-4),
    bankName: card.bankCode?.trim()
      ? card.bankName?.trim() || banks?.find((bank) => bank.code === card.bankCode)?.name || card.bankCode
      : T.bankMissing,
  } : null;
  const bankOnlyAccountName = card ? normalizeAccountName(card.accountName) : null;
  return { dialog, open, closeDialog: () => setDialog(null), returnFocus: () => trigger.current,
    bankOnly: dialog?.kind === "card" && dialog.bankOnly === true,
    bankOnlyAvailable, bankOnlyBlockedReason, openBankOnly, currentCardSummary, bankOnlyAccountName };
}

export function c7BankCardReadState(options: Read<RobotOptions>, accounts: Read<RobotPayoutAccounts>, onRetry: () => void) {
  const bankDirectoryFailed = options === "error";
  const bankAccountFailed = accounts === "error";
  const readFailure: BankCardReadFailure | undefined = bankAccountFailed
    ? { title: T.cardFailTitle, detail: T.cardReloadFail, blockedReason: T.cardFailTitle }
    : bankDirectoryFailed
      ? { title: T.bankDirectoryFailTitle, detail: T.bankDirectoryFailReason, blockedReason: T.bankDirectoryFailReason }
      : undefined;
  return { bankDirectoryFailed, bankAccountFailed, readFailure, retryBankCardRead: onRetry };
}

export function C7PayoutPanels({ detail, canWrite, writeBlocked, options, accounts, loading, onRetry, onReload }: {
  detail: RobotDetail;
  canWrite: boolean;
  writeBlocked?: string;
  options: Read<RobotOptions>;
  accounts: Read<RobotPayoutAccounts>;
  loading: boolean;
  onRetry: () => void;
  onReload: () => Promise<boolean>;
}) {
  const { recovery, clearRecovery } = useC7Detail();
  const lastAccounts = useRef<{ userId: number; value: RobotPayoutAccounts } | null>(null);
  if (accounts && accounts !== "error") {
    lastAccounts.current = { userId: detail.userId, value: accounts };
  } else if (lastAccounts.current && lastAccounts.current.userId !== detail.userId) {
    lastAccounts.current = null;
  }
  const original = recovery?.original;
  const address = original?.kind === "PAYOUT_ADDRESS" ? original : undefined;
  const bank = original?.kind === "PAYOUT_BANK_CARD" ? original : undefined;

  const ready = options && options !== "error" && accounts && accounts !== "error" ? { options, accounts } : null;
  const { bankDirectoryFailed, bankAccountFailed, readFailure, retryBankCardRead } = c7BankCardReadState(options, accounts, onRetry);
  const payoutReadFailed = bankDirectoryFailed || bankAccountFailed;
  const banks = options && options !== "error" ? options.banks : undefined;
  const bankRequired = !!banks?.length;
  const effectiveAccounts = accounts && accounts !== "error" ? accounts : lastAccounts.current?.value ?? null;
  const card = accounts && accounts !== "error" ? accounts.bankCard : null;
  const effectiveCard = effectiveAccounts?.bankCard ?? null;
  const readBlocked = writeBlocked ?? (loading ? "正在加载…" : undefined);
  const cardBlocked = readFailure?.blockedReason ?? (card?.inUse ? T.cardInUse : readBlocked);
  const { dialog, open, closeDialog, returnFocus, bankOnly, bankOnlyAvailable, bankOnlyBlockedReason, openBankOnly, currentCardSummary } = useC7PayoutDialog({ canWrite, card, banks, cardBlocked });
  const active = address ? { kind: "address", network: address.args.network } as const : bank ? { kind: "card" } as const : dialog;
  const close = () => { closeDialog(); if (address || bank) clearRecovery(); };
  const showCardBank = bankRequired || Boolean(card?.bankName?.trim());
  const directoryNotice = canWrite && bankDirectoryFailed && !bankAccountFailed && readFailure ? (
    <div className="c7-withdrawals-dir-notice">
      <Notice tone="warn" action={<Button size="sm" loading={loading} loadingText="重试中…" onClick={retryBankCardRead}>{T.retry}</Button>}>
        {readFailure.detail}
      </Notice>
    </div>
  ) : null;
  const addressRows = ready ? ready.options.payoutNetworks.map((network) => ({ network, bound: ready.accounts.addresses.find((item) => item.network === network) ?? null })) : [];
  const busyRows = addressRows.filter((row) => row.bound?.inUse);
  const selectedNetwork = active?.kind === "address" ? active.network : undefined;
  const selectedBound = selectedNetwork
    ? effectiveAccounts?.addresses.find((item) => item.network === selectedNetwork) ?? null
    : null;
  const addressDialogBlocked = payoutReadFailed ? T.addressFailTitle : selectedBound?.inUse ? T.addressInUse(selectedNetwork!) : readBlocked;
  const cardDialogBlocked = readFailure?.blockedReason ?? (effectiveCard?.inUse ? T.cardInUse : readBlocked);

  return (
    <div className="c7-withdrawals-split">
      <Panel title={T.addressTitle} explain={T.addressExplain} sub={businessZone().label} flush>
        {payoutReadFailed ? (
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
                        <Button size="sm" variant="secondary" disabledReason={bound?.inUse ? T.addressInUse(network) : readBlocked}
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
          <>
            {bankOnlyAvailable && (
              <Button size="sm" variant="primary" disabledReason={bankOnlyBlockedReason} onClick={openBankOnly}>{T.selectBank}</Button>
            )}
            <Button size="sm" variant="secondary" disabledReason={cardBlocked} onClick={open({ kind: "card" })}>{T.replaceCard}</Button>
          </>
        )}>
        {bankAccountFailed ? (
          <BlockState state="error" title={T.cardFailTitle} detail={T.failDetail} onRetry={retryBankCardRead} retrying={loading} />
        ) : accounts === null ? (
          <BlockState state="loading" title="正在加载…" />
        ) : card ? (
          <>
            <Facts>
              {showCardBank && <Fact k={T.bank}>{card.bankName?.trim() || T.bankMissing}</Fact>}
              <Fact k={T.accountName}>{card.accountName}</Fact>
              {/* 银行卡只显示脱敏尾号、不给复制（TX-30），写法同操作记录。 */}
              <Fact k={T.accountNo}><span data-mono="">{`尾号 ${digitsOf(card.accountNo).slice(-4)}`}</span></Fact>
              <Fact k={T.effectiveAt}>{formatBusinessTimeCompact(card.effectiveAt)}</Fact>
            </Facts>
            {directoryNotice}
            {canWrite && card.inUse && <p className="c7-withdrawals-why">{T.cardInUse}</p>}
          </>
        ) : (
          <>
            {directoryNotice}
            <C7StateCard title={T.cardEmptyTitle} detail={T.cardEmptyDetail}
              actions={canWrite && <Button size="sm" variant="secondary" disabledReason={cardBlocked} onClick={open({ kind: "card" })}>{T.bindCard}</Button>} />
          </>
        )}
      </Panel>

      {canWrite && selectedNetwork && (ready || effectiveAccounts !== null || address) && (
        <C7AddressConfirm key={address?.commandKey} detail={detail} network={selectedNetwork}
          current={selectedBound?.address ?? null} initialDraft={address?.args.body}
          writeBlocked={addressDialogBlocked} readFailed={payoutReadFailed} reloading={loading}
          returnFocus={returnFocus} onClose={close} onDone={() => { close(); void onReload(); }} onRetry={onRetry} onReload={onReload} />
      )}
      {canWrite && active?.kind === "card" && (accounts !== null || effectiveAccounts !== null || bank) && (
        <C7BankCardDrawer key={bank?.commandKey} detail={detail} current={effectiveCard} banks={banks}
          bankOnly={bank ? bank.args.bankOnly === true : bankOnly} currentCardSummary={currentCardSummary} initialDraft={bank?.args.body}
          writeBlocked={cardDialogBlocked} readFailure={readFailure} reloading={loading}
          onClose={close} onDone={() => { close(); void onReload(); }} onRetry={retryBankCardRead} onReload={onReload} />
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
function C7AddressConfirm({ detail, network, current, initialDraft, writeBlocked, readFailed, reloading, returnFocus, onClose, onDone, onRetry, onReload }: {
  detail: RobotDetail;
  network: RobotPayoutNetwork;
  current: string | null;
  initialDraft?: RobotPayoutAddressRequest;
  writeBlocked?: string;
  readFailed: boolean;
  reloading: boolean;
  returnFocus: () => HTMLElement | null;
  onClose: () => void;
  onDone: () => void;
  onRetry: () => void;
  onReload: () => Promise<boolean>;
}) {
  const command = useC7CommandDialog(onClose);
  const [value, setValue] = useState(initialDraft?.address ?? "");
  const [touched, setTouched] = useState(false);
  const [serverInvalid, setServerInvalid] = useState(false);
  const address = value.trim();
  const valid = ADDRESS.test(address);
  const same = valid && current !== null && address.toLowerCase() === current.toLowerCase();
  const blockedReason = writeBlocked ?? (!address ? T.addressEmpty : !valid || serverInvalid ? T.addressError : same ? T.addressSame : undefined);
  const replacing = current !== null;
  const { userId, userNo, nickname } = detail;
  const title = replacing ? T.replaceAddressTitle(nickname, network) : T.bindAddressTitle(nickname, network);

  const submit = (note: string) => {
    void command.submit<"PAYOUT_ADDRESS">({
      kind: "PAYOUT_ADDRESS", scope: robotReceiptScope("PAYOUT_ADDRESS", userId),
      args: { userId, network, body: { address, operationNote: note } },
      targets: [{ userId, userNo, nickname }],
      origin: { page: "detail", tab: "withdrawals" }, object: `${T.addressTitle} · ${network}`,
    }, {
      title: replacing ? T.notReplaced : "没有绑定", writeBlocked: blockedReason,
      onSuccess: () => { toast.success(T.doneAddress); onDone(); },
      onRejected: async (code, message) => {
        if (code === "ROBOT_PAYOUT_ACCOUNT_IN_USE") {
          await onReload();
          return c7PayoutInUseError(T.addressInUseRejected(network));
        }
        if (code === "ROBOT_PAYOUT_ACCOUNT_INVALID") {
          setTouched(true);
          setServerInvalid(true);
        }
        return c7CommandError(code, replacing ? T.notReplaced : "没有绑定", message);
      },
    });
  };

  const retryButton = <Button size="sm" loading={reloading} loadingText="重试中…" onClick={onRetry}>{T.retry}</Button>;
  const confirmError: C7ConfirmError | undefined = serverInvalid ? undefined
    : command.error
      ? readFailed
        ? {
            ...command.error,
            text: <>{command.error.text} {T.addressReloadFail}</>,
            final: true,
            action: <>{retryButton}{command.error.action}</>,
          }
        : command.error
      : readFailed
        ? { title: T.addressFailTitle, text: T.addressReloadFail, tone: "warn", final: true, action: retryButton }
        : undefined;

  return (
    <C7Confirm adjust
      title={title}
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
      error={confirmError} phase={command.phase} initialNote={initialDraft?.operationNote}
      returnFocus={returnFocus} onCancel={onClose} onConfirm={submit}>
      <Field label={replacing ? T.newAddressField : T.addressField} required
        help={T.addressHelp} error={touched && address && (!valid || serverInvalid) ? T.addressError : undefined}>
        <Input className="c7-withdrawals-mono" value={value} spellCheck={false} autoComplete="off" maxLength={64}
          onChange={(event) => { setValue(event.target.value); if (serverInvalid) { setServerInvalid(false); command.clear(); } }}
          onBlur={() => setTouched(true)} />
      </Field>
    </C7Confirm>
  );
}

/** 绑定或替换越南银行卡（画板 16 ④⑤）：两个字段用抽屉，点「绑定银行卡」在抽屉上叠确认框，取消回到抽屉，填的还在（OP-12、OP-31）。 */
function C7BankCardDrawer({ detail, current, banks, bankOnly, currentCardSummary, initialDraft, writeBlocked, readFailure, reloading, onClose, onDone, onRetry, onReload }: {
  detail: RobotDetail;
  current: RobotPayoutAccounts["bankCard"];
  banks?: readonly RobotBank[] | null;
  bankOnly: boolean;
  currentCardSummary?: { accountName: string; accountNoTail: string; bankName: string } | null;
  initialDraft?: RobotBankCardRequest;
  writeBlocked?: string;
  readFailure?: BankCardReadFailure;
  reloading: boolean;
  onClose: () => void;
  onDone: () => void;
  onRetry: () => void;
  onReload: () => Promise<boolean>;
}) {
  const command = useC7CommandDialog(onClose);
  const [name, setName] = useState(bankOnly ? "" : initialDraft?.accountName ?? "");
  const [number, setNumber] = useState(bankOnly ? "" : initialDraft?.accountNo ?? "");
  const [bankCode, setBankCode] = useState(initialDraft?.bankCode ?? "");
  const [bankQuery, setBankQuery] = useState<string | null>(null);
  const [touched, setTouched] = useState({ bank: false, name: false, number: false });
  const [confirming, setConfirming] = useState(false);
  const [rejectedText, setRejectedText] = useState<string | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const replacing = current !== null;
  const bankRequired = !!banks?.length;
  const selectedBank = banks?.find((bank) => bank.code === bankCode);
  const bankText = bankQuery ?? selectedBank?.name ?? "";
  const bankNeedle = bankQuery === null ? "" : foldBankSearch(bankQuery);
  const bankNeedleCompact = bankNeedle.replace(/\s+/g, "");
  const bankOptions: SearchOption[] = bankRequired
    ? banks
      .filter((bank) => {
        if (!bankNeedle) return true;
        const foldedName = foldBankSearch(bank.name);
        const foldedCode = foldBankSearch(bank.code);
        return foldedName.includes(bankNeedle) || foldedCode.includes(bankNeedle)
          || (bankNeedleCompact.length > 0 && (foldedName.replace(/\s+/g, "").includes(bankNeedleCompact) || foldedCode.replace(/\s+/g, "").includes(bankNeedleCompact)));
      })
      .map((bank) => ({
        value: bank.code,
        label: bank.name,
        extra: bank.code.trim().toLowerCase() === bank.name.trim().toLowerCase() ? undefined : bank.code,
      }))
    : [];
  const currentBankLabel = bankOnly ? T.bankMissing : current?.bankName?.trim()
    || (current?.bankCode ? banks?.find((bank) => bank.code === current.bankCode)?.name : undefined)
    || T.bankMissing;
  const nextBankLabel = selectedBank?.name ?? "—";
  const rawAccountName = bankOnly ? current?.accountName ?? "" : name;
  const accountName = bankRequired || bankOnly ? normalizeAccountName(rawAccountName) : rawAccountName.trim();
  const accountNo = bankOnly ? current?.accountNo ?? "" : digitsOf(number);
  const digits = digitsOf(accountNo);
  const errors = {
    name: !accountName ? T.accountNameError
      : bankRequired && !/^[A-Z ]{2,100}$/.test(accountName) ? T.normalizedAccountNameError : undefined,
    number: bankOnly || /^\d{8,24}$/.test(digits) ? undefined : T.accountNoError,
  };
  const same = replacing && accountName === current.accountName && digits === digitsOf(current.accountNo)
    && (!bankRequired || selectedBank?.code === current.bankCode);
  const bankModeBlock = bankRequired ? (!selectedBank ? T.bankRequired : errors.name ?? errors.number) : undefined;
  const blockedReason = writeBlocked ?? bankModeBlock ?? (same ? (bankRequired ? T.bankCardSame : T.cardSame) : undefined);
  const dirty = !!((!bankOnly && (name || number)) || (bankRequired && bankCode));
  const leaveGuard = useLeaveGuard(dirty, onClose, undefined, undefined, command.phase === "submitting");
  const { userId, userNo, nickname } = detail;
  const title = bankOnly ? T.selectBankTitle(nickname) : replacing ? T.replaceCardTitle(nickname) : T.bindCardTitle(nickname);
  const bankError = touched.bank && !selectedBank && bankText.trim() ? T.bankRequired : undefined;
  const bankChangedSameNumber = replacing && bankRequired && digitsOf(current.accountNo) === digits
    && Boolean(selectedBank) && current.bankCode !== selectedBank?.code;
  const impact = !replacing
    ? T.bindCardImpact
    : (bankOnly || bankChangedSameNumber)
      ? T.replaceBankOnlyImpact(nextBankLabel)
      : T.replaceCardImpact;
  const cardSummary = currentCardSummary ?? (current ? {
    bankName: T.bankMissing,
    accountName: current.accountName,
    accountNoTail: digitsOf(current.accountNo).slice(-4),
  } : null);
  const canKeepOriginalCard = !bankOnly || (bankRequired && current !== null && !current.bankCode?.trim());
  const save = () => {
    if (blockedReason || !canKeepOriginalCard) return;
    if (errors.name || errors.number) { setTouched({ bank: true, name: true, number: true }); return; }
    setConfirming(true);
  };
  const submit = (note: string) => {
    if (blockedReason || !canKeepOriginalCard || errors.name || errors.number) return;
    void command.submit<"PAYOUT_BANK_CARD">({
      kind: "PAYOUT_BANK_CARD", scope: robotReceiptScope("PAYOUT_BANK_CARD", userId),
      args: { userId, ...(bankOnly && { bankOnly: true }),
        body: { accountName, accountNo, operationNote: note, ...(selectedBank && { bankCode: selectedBank.code }) } },
      targets: [{ userId, userNo, nickname }],
      origin: { page: "detail", tab: "withdrawals" }, object: T.cardTitle,
    }, {
      title: replacing ? T.notReplaced : "没有绑定", writeBlocked,
      onSuccess: () => { toast.success(T.doneCard); onDone(); },
      onRejected: async (code, message) => {
        if (code === "ROBOT_PAYOUT_ACCOUNT_IN_USE") {
          setRejectedText(T.cardInUseRejected);
          await onReload();
          return c7PayoutInUseError(T.cardInUseRejected);
        }
        const err = c7CommandError(code, replacing ? T.notReplaced : "没有绑定", message);
        setRejectedText(typeof err.text === "string" ? err.text : null);
        return err;
      },
    });
  };

  const retryButton = <Button size="sm" loading={reloading} loadingText="重试中…" onClick={onRetry}>{T.retry}</Button>;
  const readFailureDetail = readFailure && (rejectedText ? `${rejectedText} ${readFailure.detail}` : readFailure.detail);
  const confirmError: C7ConfirmError | undefined = command.error
    ? readFailure
      ? {
          ...command.error,
          text: <>{command.error.text} {readFailure.detail}</>,
          final: true,
          action: <>{retryButton}{command.error.action}</>,
        }
      : command.error
    : readFailure
      ? { title: readFailure.title, text: readFailureDetail, tone: "warn", final: true, action: retryButton }
      : undefined;

  return (
    <>
      <Drawer open onClose={leaveGuard.askClose} onPointerDownOutside={leaveGuard.keepDraftForLeaveLink} title={bankOnly ? T.selectBankDrawer : replacing ? T.replaceCardDrawer : T.bindCardDrawer} icon={SlidersHorizontal} tone="role-other"
        busy={command.phase === "submitting"} keepOnControls={dirty}
        sub={<>{detail.nickname} <span data-mono="">{detail.userNo}</span></>}
        footer={(
          <div className="rd-decision">
            <Button variant="secondary" onClick={leaveGuard.askClose}>{C7_TEXT.cancel}</Button>
            <span className="rd-decision-spacer" />
            <Button ref={saveRef} variant="primary" disabledReason={blockedReason} onClick={save}>{bankOnly ? T.selectBank : replacing ? T.replaceCard : T.bindCard}</Button>
          </div>
        )}>
        {readFailure && (
          <Notice tone="warn" title={readFailure.title} action={retryButton}>
            {readFailureDetail}
          </Notice>
        )}
        {bankOnly && cardSummary && (
          <p className="c7-withdrawals-current">
            当前：{cardSummary.bankName} · {cardSummary.accountName} · <span className="c7-method-part" data-mono="">{`尾号 ${cardSummary.accountNoTail}`}</span>
          </p>
        )}
        {bankOnly && errors.name && <Notice tone="warn">{T.bankOnlyNameInvalid}</Notice>}
        <div className="c7-withdrawals-form">
          {bankRequired && (
            <Field label={T.bank} required error={bankError}>
              {(control) => (
                <SearchSelect
                  {...control}
                  aria-label={T.bank}
                  aria-required
                  placeholder={T.bankPlaceholder}
                  value={bankText}
                  onChange={(next) => {
                    setBankQuery(next);
                    setBankCode("");
                    setTouched((now) => ({ ...now, bank: false }));
                    if (!readFailure) setRejectedText(null);
                  }}
                  options={bankOptions}
                  selected={selectedBank?.code}
                  onSelect={(code) => {
                    setBankCode(code);
                    setBankQuery(null);
                    setTouched((now) => ({ ...now, bank: false }));
                    if (!readFailure) setRejectedText(null);
                  }}
                  onBlur={() => setTouched((now) => ({ ...now, bank: true }))}
                  empty={T.bankEmpty}
                />
              )}
            </Field>
          )}
          {!bankOnly && (
            <>
              <Field label={T.accountName} required help={bankRequired ? T.accountNameHelpBank : T.accountNameHelp} error={touched.name ? errors.name : undefined}>
                <Input value={name} maxLength={bankRequired ? undefined : 64} autoComplete="off" onChange={(event) => { setName(event.target.value); if (!readFailure) setRejectedText(null); }}
                  onBlur={() => { if (bankRequired) setName(accountName); setTouched((now) => ({ ...now, name: true })); }} />
              </Field>
              <Field label={T.accountNo} required help={bankRequired ? T.accountNoHelpBank : T.accountNoHelp} error={touched.number ? errors.number : undefined}>
                <Input className="c7-withdrawals-mono" inputMode="numeric" value={number} maxLength={32} autoComplete="off" onChange={(event) => { setNumber(event.target.value); if (!readFailure) setRejectedText(null); }} onBlur={() => setTouched((now) => ({ ...now, number: true }))} />
              </Field>
            </>
          )}
        </div>
      </Drawer>
      {confirming && (
        <C7Confirm adjust
          title={title}
          impact={impact}
          facts={[
            { label: "机器人", value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
            ...(bankRequired ? [{
              label: T.bank,
              value: replacing
                ? (current.bankCode === selectedBank?.code && current.bankName?.trim()
                  ? nextBankLabel
                  : <Change from={currentBankLabel} to={nextBankLabel} />)
                : <Change from={T.notSet} to={nextBankLabel} />,
            }] : []),
            {
              label: T.accountName,
              value: bankRequired && replacing && current.accountName === accountName
                ? accountName
                : <Change from={current ? current.accountName : T.notSet} to={accountName} />,
            },
            {
              label: T.accountNo,
              value: bankRequired && replacing && digitsOf(current.accountNo) === digits
                ? <span data-mono="">{`尾号 ${digits.slice(-4)}`}</span>
                : <Change from={current ? <span data-mono="">{`尾号 ${digitsOf(current.accountNo).slice(-4)}`}</span> : T.notSet} to={<span data-mono="">{`尾号 ${digits.slice(-4)}`}</span>} />,
            },
          ]}
          confirmLabel={bankOnly ? T.confirmSelectBank : replacing ? T.confirmReplace : T.confirmBind}
          error={confirmError} phase={command.phase} initialNote={initialDraft?.operationNote} blockedReason={blockedReason}
          returnFocus={() => saveRef.current} onCancel={() => { command.clear(); setConfirming(false); }} onConfirm={submit} />
      )}
      <LeaveDialog guard={leaveGuard} />
    </>
  );
}
