import type { ReactNode } from "react";
import type { PendingFailure, PendingRow } from "../../pending";
import type { Block } from "../../use-block";
import type { SupportHomeContext } from "../home-context";

type Read = Pick<Block<unknown>, "data" | "error" | "loading">;
export type AdminHomeExtension = {
  rows: (PendingRow | PendingFailure)[];
  /** Only pending sources affect the pending total. Card reads affect the header independently. */
  reads: Read[];
  cardReads: Read[];
  polling: boolean;
  card: ReactNode;
};

/** ALL only. Use refreshKey for page refresh, the failed source's reload for each retry. */
export function useAdminHomeExtension(_home: SupportHomeContext): AdminHomeExtension {
  return { rows: [], reads: [], cardReads: [], polling: false, card: null };
}
