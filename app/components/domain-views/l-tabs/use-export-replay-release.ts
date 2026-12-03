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
    ask(
      record: T, operation: ReactNode, onRelease: (released: T) => void, target?: ReactNode,
      canRelease: (saved: T) => boolean = saved => !!saved.replayRejection,
    ) {
      const current = () => store.list().find(item => item.commandKey === record.commandKey && item.fingerprint === record.fingerprint);
      const releasable = () => {
        const saved = current();
        return saved && canRelease(saved) ? saved : undefined;
      };
      verified.ask({
        operation, target, createdAt: record.createdAt,
        getSnapshot: () => {
          const saved = releasable();
          return saved ? JSON.stringify(saved) : undefined;
        },
        release: () => {
          const saved = releasable();
          if (!saved) return false;
          store.forget(saved.fingerprint, saved.commandKey);
          if (current()) return false;
          onRelease(saved);
        },
      });
    },
  };
}
