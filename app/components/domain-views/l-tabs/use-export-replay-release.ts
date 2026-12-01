import type { ReactNode } from "react";
import type { PendingMutationRecord, PendingMutationStore } from "@/lib/admin/pending-mutation-store";
import { useVerifiedRelease } from "../verified-release";
import type { LCtx } from "./types";

export function useExportReplayRelease<T extends PendingMutationRecord>(
  store: Pick<PendingMutationStore<T>, "list" | "forget">,
  toast: LCtx["toast"],
) {
  const verified = useVerifiedRelease(toast);
  return {
    dialog: verified.dialog,
    ask(record: T, operation: ReactNode, onRelease: (released: T) => void, target?: ReactNode) {
      const current = () => store.list().find(item => item.commandKey === record.commandKey && item.replayRejection);
      verified.ask({
        operation, target, createdAt: record.createdAt,
        getSnapshot: () => {
          const saved = current();
          return saved ? JSON.stringify(saved) : undefined;
        },
        release: () => {
          const saved = current();
          if (!saved) return false;
          store.forget(saved.fingerprint, saved.commandKey);
          if (current()) return false;
          onRelease(saved);
        },
      });
    },
  };
}
