export function isAccountRoutedBank(bankCode?: string | null, bankName?: string | null) {
  return bankCode?.trim() === "ACCOUNT_ROUTED" || bankName?.trim() === "ACCOUNT_ROUTED";
}
