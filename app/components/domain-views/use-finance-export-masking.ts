import { useEffect, useRef, useState } from "react";
import { fetchExportMaskingOptions, type ExportMaskingKind } from "@/lib/admin/export-masking";
import { captureFinanceExportSession } from "@/lib/admin/finance-export-masking";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";

export function useFinanceExportMasking(owner: string | undefined, kind: ExportMaskingKind) {
  type Options = { owner: string; isCurrent: () => boolean; selectable?: ReadonlySet<ExportMaskingKind> };
  const [options, setOptions] = useState<Options>();
  const latest = useRef<Options | undefined>(undefined);
  const readVersion = useRef(0);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    const isCurrent = captureFinanceExportSession();
    const version = ++readVersion.current;
    const receive = (selectable?: ReadonlySet<ExportMaskingKind>) => {
      if (!active || !isCurrent() || readVersion.current !== version) return;
      latest.current = { owner, isCurrent, selectable };
      setOptions(latest.current);
    };
    if (isCurrent()) void fetchExportMaskingOptions().then(receive, () => receive());
    return () => {
      active = false;
      if (latest.current?.isCurrent === isCurrent) latest.current = undefined;
    };
  }, [owner, reload]);

  const currentOptions = options?.owner === owner && options?.isCurrent() ? options : undefined;
  const canSelectMasking = currentOptions?.selectable?.has(kind) === true;
  const maskingOptionsReadFailed = currentOptions !== undefined && currentOptions.selectable === undefined;
  const refreshMaskingOptions = (isCurrent: () => boolean) => {
    if (!isCurrent()) return;
    readVersion.current += 1;
    latest.current = undefined;
    setOptions(undefined);
    setReload(value => value + 1);
    announcePermissionDenied();
  };
  const readMaskingChoice = (value: string | undefined) => {
    const current = latest.current;
    return financeExportMaskingChoice(current?.owner === owner && current?.isCurrent() === true && current.selectable?.has(kind) === true, value);
  };
  return { canSelectMasking, maskingOptionsReadFailed, readMaskingChoice, refreshMaskingOptions };
}

/** The confirm form supplies its current choice. Its existing masked-only copy uses the legacy request. */
export const defaultFinanceExportMaskingChoice = "false";
export function financeExportMaskingChoice(canSelect: boolean, value: string | undefined): boolean | undefined {
  if (!canSelect) return undefined;
  if (value === defaultFinanceExportMaskingChoice) return false;
  if (value === "true") return true;
}
