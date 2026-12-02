import { useEffect, useState } from "react";
import { fetchExportMaskingOptions, type ExportMaskingKind } from "@/lib/admin/export-masking";

export function useFinanceExportMasking(owner: string | undefined, kind: ExportMaskingKind) {
  const [options, setOptions] = useState<{ owner: string; selectable?: ReadonlySet<ExportMaskingKind> }>();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    void fetchExportMaskingOptions().then(selectable => {
      if (active) setOptions({ owner, selectable });
    }, () => {
      if (active) setOptions({ owner });
    });
    return () => { active = false; };
  }, [owner, reload]);

  const currentOptions = options?.owner === owner ? options : undefined;
  const canSelectMasking = currentOptions?.selectable?.has(kind) === true;
  const maskingOptionsReadFailed = currentOptions !== undefined && currentOptions.selectable === undefined;
  const refreshMaskingOptions = () => {
    setOptions(undefined);
    setReload(value => value + 1);
  };
  return { canSelectMasking, maskingOptionsReadFailed, refreshMaskingOptions };
}

/** The confirm form supplies its current choice. Its existing masked-only copy uses the legacy request. */
export const defaultFinanceExportMaskingChoice = "false";
export function financeExportMaskingChoice(canSelect: boolean, value: string | undefined): boolean | undefined {
  if (!canSelect) return undefined;
  if (value === defaultFinanceExportMaskingChoice) return false;
  if (value === "true") return true;
}
