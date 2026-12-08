"use client";

/**
 * 提现「退回」「标已到账」的确认框和它们用的小工具（画板 10 ①②、12 ①②），机器人详情「提现」页签和机器人待处理「提现」页签共用。
 * 从 pending-tabs/withdrawals.tsx 原样抽出：样子、文字和前后值算法都不变。
 */
import { Fragment } from "react";
import { Change } from "@/app/components/rd";
import { isAccountRoutedBank } from "@/lib/admin/bank-routing";
import { robotReceiptScope, type RobotRef, type Withdrawal } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { c7CommandError, useC7CommandDialog } from "../../c7-command";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";

export type C7WithdrawalDecide = "return" | "arrive";

/** 画板 12 和 10 ② 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、补的。 */
export const C7_DECIDE_TEXT = {
  returnLabel: "退回",
  arriveLabel: "标已到账",
  returnTitle: "退回这笔提现",
  returnImpact: "提现金额和抵扣手续费用掉的 UVT 回到余额，App 里显示为已退回。",
  returnImpactNoUvt: "提现金额回到余额，App 里显示为已退回。", // （加）没有用 UVT 抵扣手续费时
  returnConfirm: "确认退回",
  arriveTitle: "把这笔提现标为已到账",
  arriveImpact: "App 里显示为已到账，钱不回余额，不会真实打款。",
  arriveConfirm: "确认已到账",
  decided: "这笔提现刚才已被处理，请刷新列表核对最新状态。",
  decidedReturn: "没有退回",
  decidedArrive: "没有标为已到账", // （加）同一句的标已到账版本
  refreshList: "刷新列表",
  doneReturn: "已退回这笔提现", // （加）成功提示
  doneArrive: "已标为已到账", // （加）成功提示
} as const;

export function useC7WithdrawalCommand(onClose: () => void) {
  const command = useC7CommandDialog(onClose);

  function decide({
    action, withdrawalNo, robot, page, note, writeBlocked, onSuccess, alreadyDecided,
  }: {
    action: C7WithdrawalDecide; withdrawalNo: string; robot: RobotRef; page: "detail" | "pending";
    note: string; writeBlocked?: string; onSuccess: () => void; alreadyDecided: () => C7ConfirmError;
  }) {
    const returning = action === "return";
    const kind = returning ? "WITHDRAWAL_RETURN" : "WITHDRAWAL_ARRIVE";
    const title = returning ? C7_DECIDE_TEXT.decidedReturn : C7_DECIDE_TEXT.decidedArrive;
    const label = returning ? C7_DECIDE_TEXT.returnLabel : C7_DECIDE_TEXT.arriveLabel;
    const { userId, userNo, nickname } = robot;
    void command.submit<"WITHDRAWAL_ARRIVE" | "WITHDRAWAL_RETURN">({
      kind, scope: robotReceiptScope(kind, withdrawalNo),
      args: { withdrawalNo, body: { operationNote: note } },
      targets: [{ userId, userNo, nickname }],
      origin: { page, tab: "withdrawals" }, object: `${label} · ${withdrawalNo}`,
    }, {
      title, writeBlocked, onSuccess,
      onRejected: (code, message) => code === "ROBOT_PENDING_ALREADY_DECIDED" ? alreadyDecided()
        : c7CommandError(code, title, message),
    });
  }

  return { ...command, decide };
}

export const c7Zero = (value: string) => /^[+-]?0*(?:\.0*)?$/.test(value);

/** 十进制字符串相加（余额前后值）：按位对齐成整数再加，不经过浮点。 */
export function c7AddDecimal(a: string, b: string) {
  const scale = Math.max(a.split(".")[1]?.length ?? 0, b.split(".")[1]?.length ?? 0);
  const scaled = (value: string) => {
    const negative = value.startsWith("-");
    const [int, fraction = ""] = value.replace(/^[+-]/, "").split(".");
    const n = BigInt(int + fraction.padEnd(scale, "0"));
    return negative ? -n : n;
  };
  const sum = scaled(a) + scaled(b);
  const digits = (sum < BigInt(0) ? -sum : sum).toString().padStart(scale + 1, "0");
  return `${sum < BigInt(0) ? "-" : ""}${scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits}`;
}

export const C7_BANK_MISSING = "未选银行";

/** 旧契约省略银行字段，旧路由单也不列开户银行。 */
export const c7HasBankField = (row: Pick<Withdrawal, "bankCode" | "bankName">) =>
  (row.bankName !== undefined || row.bankCode !== undefined) && !isAccountRoutedBank(row.bankCode, row.bankName);

export const c7BankDisplayName = (row: Pick<Withdrawal, "bankCode" | "bankName">) =>
  c7HasBankField(row) ? row.bankName?.trim() || row.bankCode?.trim() || C7_BANK_MISSING : null;

/** 提现方式：「USDT · BEP20」「越南银行卡 · Vietcombank · 尾号 6789」（旧响应省略银行字段时保持「越南银行卡 · 尾号 6789」）；每段不拆字，只在「 · 」处换行。 */
export const c7WithdrawalMethod = (row: Withdrawal) => {
  if (row.rail !== "BANK") return `USDT · ${(row.network ?? "").replace(/^USDT-/, "")}`;
  const tail = `尾号 ${(row.accountNo ?? "").replace(/\s+/g, "").slice(-4)}`;
  const bank = c7BankDisplayName(row);
  const parts = bank ? ["越南银行卡", bank, tail] : ["越南银行卡", tail];
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && " · "}
          <span className="c7-method-part">{part}</span>
        </Fragment>
      ))}
    </>
  );
};

/** 手续费：USDT、UVT 哪种不是 0 写哪种（画板写「2.5 UVT」），都是 0 写 0。 */
export const c7FeeParts = (row: Withdrawal) => [
  ...(c7Zero(row.feeUsdt) ? [] : [{ value: row.feeUsdt, unit: "USDT" }]),
  ...(c7Zero(row.feeUvt) ? [] : [{ value: row.feeUvt, unit: "UVT" }]),
];

/** 列表里的钱：往来的钱用青（VS-17），0 淡一档；单位弱文字。 */
export const c7Money = (value: string, unit?: string) => (
  <><span className={c7Zero(value) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{amountDisplay(value)}</span>{unit && <span className="rd-weak"> {unit}</span>}</>
);

/** 退回和标已到账的确认框。balance 是这个机器人现在的余额（退回要用它算前后值）。 */
export function C7WithdrawalDecideConfirm({ action, row, robot, balance, error, phase, blockedReason, initialNote, returnFocus, onCancel, onConfirm }: {
  action: C7WithdrawalDecide;
  row: Withdrawal;
  robot: { nickname: string; userNo: string };
  balance: { usdt: string; uvt: string } | null;
  error?: C7ConfirmError;
  phase?: C7ConfirmPhase;
  blockedReason?: string;
  initialNote?: string;
  returnFocus?: () => HTMLElement | null;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}) {
  const T = C7_DECIDE_TEXT;
  const robotValue = <C7RobotName nickname={robot.nickname} userNo={robot.userNo} />;
  const order = <><span data-mono="">{row.withdrawalNo}</span> · {c7WithdrawalMethod(row)}</>;
  if (action === "return") {
    if (!balance) return null;
    return (
      <C7Confirm irreversible title={T.returnTitle} impact={c7Zero(row.feeUvt) ? T.returnImpactNoUvt : T.returnImpact}
        lead={{ label: "退回金额", value: amountDisplay(row.amountUsdt), unit: "USDT" }}
        facts={[
          { label: "机器人", value: robotValue },
          { label: "提现单", value: order },
          ...(c7Zero(row.feeUvt) ? [] : [{ label: "退回 UVT 手续费", value: `${amountDisplay(row.feeUvt)} UVT` }]),
          { label: "USDT 余额", value: <Change from={amountDisplay(balance.usdt)} to={`${amountDisplay(c7AddDecimal(balance.usdt, row.amountUsdt))} USDT`} /> },
          ...(c7Zero(row.feeUvt) ? [] : [{ label: "UVT 余额", value: <Change from={amountDisplay(balance.uvt)} to={`${amountDisplay(c7AddDecimal(balance.uvt, row.feeUvt))} UVT`} /> }]),
        ]}
        confirmLabel={T.returnConfirm} error={error} phase={phase} blockedReason={blockedReason} initialNote={initialNote} returnFocus={returnFocus}
        onCancel={onCancel} onConfirm={onConfirm} />
    );
  }
  return (
    <C7Confirm irreversible title={T.arriveTitle} impact={T.arriveImpact}
      lead={{ label: "提现金额", value: amountDisplay(row.amountUsdt), unit: "USDT" }}
      facts={[{ label: "机器人", value: robotValue }, { label: "提现单", value: order }]}
      confirmLabel={T.arriveConfirm} error={error} phase={phase} blockedReason={blockedReason} initialNote={initialNote} returnFocus={returnFocus}
      onCancel={onCancel} onConfirm={onConfirm} />
  );
}
