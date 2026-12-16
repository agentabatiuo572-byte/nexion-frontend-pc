import { create } from "zustand";
import { teamTabType } from "./team-analysis";

export const PAGE_TAB_STORAGE_KEY = "nexion-console-page-tabs";
export const ROBOT_PENDING_PATH = "/users/robots/pending";

export type PageTabRecord = {
  key: string;
  href: string;
  detailAliases?: string[];
  label: string;
  seen: number;
  scroll?: number;
  expandedMenuIds?: number[];
  objectId?: string;
  code?: string;
  /** This session's last user code confirmed by a detail read. */
  lastCode?: string;
  nickname?: string;
  read?: "loading" | "ready" | "error" | "denied";
  revoked?: boolean;
};

type AccountTabs = { adminId: number; entries: PageTabRecord[] };

export const usePageTabRecord = create<{ account?: AccountTabs }>(() => ({}));

export const tabPath = (href: string) => href.split(/[?#]/, 1)[0].replace(/\/+$/, "") || "/";
export const detailTabType = (path: string) => {
  if (/^\/users\/search\/[^/]+$/.test(path)) return "user";
  if (/^\/service\/customers\/[^/]+$/.test(path)) return "customer";
  if (path !== ROBOT_PENDING_PATH && /^\/users\/robots\/[^/]+$/.test(path)) return "robot";
  return teamTabType(path);
};
export const tabUserCode = (value: string | undefined) => value && /^U\d{8,19}$/.test(value) ? value : undefined;

function isPageTabRecord(value: unknown): value is PageTabRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<PageTabRecord>;
  const { href } = row;
  return typeof row.key === "string" && row.key.startsWith("/") && !row.key.startsWith("//")
    && typeof href === "string" && href.startsWith("/") && !href.startsWith("//")
    && !href.includes("\\")
    && typeof row.label === "string" && typeof row.seen === "number" && Number.isFinite(row.seen)
    && (row.scroll === undefined || Number.isFinite(row.scroll) && row.scroll >= 0)
    && (row.expandedMenuIds === undefined || Array.isArray(row.expandedMenuIds) && row.expandedMenuIds.every(Number.isSafeInteger))
    && (row.objectId === undefined || typeof row.objectId === "string")
    && (row.detailAliases === undefined || Array.isArray(row.detailAliases)
      && !!detailTabType(tabPath(href)) && row.detailAliases.every(alias => typeof alias === "string"
        && detailTabType(alias) === detailTabType(tabPath(href))))
    && (row.read === undefined || row.read === "loading" || row.read === "ready" || row.read === "error");
}

function readAccount(adminId: number): PageTabRecord[] {
  try {
    const account = JSON.parse(sessionStorage.getItem(PAGE_TAB_STORAGE_KEY) ?? "null") as AccountTabs | null;
    if (account?.adminId === adminId && Array.isArray(account.entries)) {
      return account.entries.filter(isPageTabRecord).map(({ code, lastCode, nickname, revoked, ...entry }) => ({
        ...entry, lastCode: typeof lastCode === "string" ? tabUserCode(lastCode) : undefined,
      }));
    }
    sessionStorage.removeItem(PAGE_TAB_STORAGE_KEY);
  } catch { /* Storage may be unavailable. The current console still works in memory. */ }
  return [];
}

export function selectPageTabAccount(adminId: number) {
  const { account } = usePageTabRecord.getState();
  if (account?.adminId === adminId || typeof window === "undefined") return;
  usePageTabRecord.setState({ account: { adminId, entries: readAccount(adminId) } });
}

export function updatePageTabRecord(adminId: number, update: (entries: PageTabRecord[]) => PageTabRecord[]) {
  const { account } = usePageTabRecord.getState();
  if (account?.adminId !== adminId) return;
  const entries = update(account.entries);
  if (entries === account.entries) return;
  usePageTabRecord.setState({ account: { adminId, entries } });
  try {
    const durableEntries = entries.flatMap(({ code, nickname, revoked, ...entry }) =>
      revoked || entry.read === "denied" ? [] : [entry]);
    sessionStorage.setItem(PAGE_TAB_STORAGE_KEY, JSON.stringify({ adminId, entries: durableEntries }));
  } catch { /* Storage may be unavailable. */ }
}

export function hidePageTabAccount() {
  usePageTabRecord.setState({ account: undefined });
}

export function clearPageTabAccount() {
  try { sessionStorage.removeItem(PAGE_TAB_STORAGE_KEY); }
  catch { /* Storage may be unavailable. */ }
  hidePageTabAccount();
}
