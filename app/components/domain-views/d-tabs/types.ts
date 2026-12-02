import type { ToastKind } from "@/lib/store/ui";
import type { ActionConfirmReq as BaseActionConfirmReq, ConfirmReq } from "../k-tabs/types";

export type ActionConfirmReq = BaseActionConfirmReq & { buttonDisabledReason?: BaseActionConfirmReq["blockedReason"]; inputsFrozen?: boolean };
export type { ConfirmReq, ConfirmChip } from "../k-tabs/types";

export type DCtx = {
  toast: (s: string, kind?: ToastKind) => void;
  openActionConfirm: (req: ActionConfirmReq) => void;
  closeExportConfirmation?: () => void;
  openConfirm: (req: ConfirmReq) => void;
};
