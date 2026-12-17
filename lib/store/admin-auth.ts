import { create } from "zustand";
import {
  beginAdminLogout,
  beginAdminLogoutVerification,
  cancelAdminLogout,
  completeAdminLogout,
  renewAdminAuthLifecycle,
} from "@/lib/admin/auth-lifecycle";
import { claimPendingCommandOwner, clearPendingCommandRecords } from "@/lib/admin/pending-mutation-store";
import type { AdminRole, EffectiveMenuNode } from "@/lib/nav/console-nav";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import type { SupportReadMode } from "@/lib/admin/session-role";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { clearPageTabAccount, hidePageTabAccount, selectPageTabAccount } from "@/lib/nav/page-tab-record";
import { selectDrawerTripSession } from "@/lib/nav/team-drawer-trip";
import { useUI } from "@/lib/store/ui";
import { DEFAULT_EXPANDED_GROUPS, useSidebarGroups } from "@/lib/store/admin-ui";

export interface AdminSession {
  adminId: number;
  username: string;
  operator: string;
  alias?: string | null;
  operatorIdentity?: AdminIdentity | null;
  role: AdminRole;
  roleCode?: string;
  authorities: string[];
  supportReadModes?: SupportReadMode[];
  supportScopedReader?: boolean;
  /** Effective nx_admin_role_menu codes from the authenticated session. */
  menuCodes?: string[];
  menuNodes?: EffectiveMenuNode[];
  passwordChangeRequired?: boolean;
}

type ConfirmedAuth = { tokenType: string; session: AdminSession };

interface AdminAuthState {
  isAuthenticated: boolean;
  operator: string;
  role: AdminRole;
  tokenType: string | null;
  session: AdminSession | null;
  sessionResolution: "unknown" | "authenticated" | "anonymous";
  /** Monotonic browser-auth lifecycle version; prevents cache reuse after logout/relogin. */
  authEpoch: number;
  logoutPending: boolean;
  logoutUnknown: boolean;
  logoutError: string | null;
  signIn: (auth: ConfirmedAuth) => void;
  beginLogout: () => void;
  cancelLogout: (auth: ConfirmedAuth) => void;
  beginLogoutVerification: () => void;
  failLogoutUnknown: (message: string) => void;
  signOut: (confirmedLogout?: boolean) => void;
}

function confirmedSession(state: AdminAuthState, { tokenType, session }: ConfirmedAuth, logoutError: string | null): Partial<AdminAuthState> {
  if (state.logoutPending || state.logoutUnknown) cancelAdminLogout();
  const identityChanged = state.session == null
    || state.session.adminId !== session.adminId
    || state.session.username !== session.username;
  const sessionKey = adminShellSessionKey(session);
  const accessChanged = adminShellSessionKey(state.session) !== sessionKey;
  if (identityChanged || accessChanged) {
    renewAdminAuthLifecycle();
    selectDrawerTripSession(sessionKey);
    useSidebarGroups.getState().setExpanded(DEFAULT_EXPANDED_GROUPS);
  }
  if (identityChanged) useUI.getState().dismissPersistentToasts();
  selectPageTabAccount(session.adminId);
  claimPendingCommandOwner(session.passwordChangeRequired ? "" : String(session.adminId));
  return {
    isAuthenticated: !session.passwordChangeRequired,
    operator: session.operator,
    role: session.role,
    tokenType,
    // Revalidation returns a fresh JSON object even when every session field is unchanged.
    session: JSON.stringify(state.session) === JSON.stringify(session) ? state.session : session,
    sessionResolution: "authenticated",
    authEpoch: identityChanged || accessChanged ? state.authEpoch + 1 : state.authEpoch,
    logoutPending: false,
    logoutUnknown: false,
    logoutError,
  };
}

/** Auth changes control access to originals, never their lifetime or ownership. */
export const useAdminAuth = create<AdminAuthState>()((set) => ({
  isAuthenticated: false,
  operator: "",
  role: "auditor",
  tokenType: null,
  session: null,
  sessionResolution: "unknown",
  authEpoch: 0,
  logoutPending: false,
  logoutUnknown: false,
  logoutError: null,
  // 退出中只有退出核对回包可以恢复会话，普通读取不能重开外壳。
  signIn: (auth) => set(state => state.logoutPending ? state : confirmedSession(state, auth, null)),
  beginLogout: () => {
    beginAdminLogout();
    set((state) => state.logoutPending ? state : ({
      logoutPending: true,
      logoutUnknown: false,
      logoutError: null,
    }));
  },
  cancelLogout: (auth) => set(state => confirmedSession(state, auth, "退出未完成，请重试。你仍处于登录状态。")),
  beginLogoutVerification: beginAdminLogoutVerification,
  failLogoutUnknown: (message) => {
    set({
      logoutPending: false,
      logoutUnknown: true,
      logoutError: message,
      sessionResolution: "unknown",
    });
  },
  signOut: (confirmedLogout) => {
    if (confirmedLogout) clearPageTabAccount();
    else hidePageTabAccount();
    selectDrawerTripSession();
    completeAdminLogout();
    clearPendingCommandRecords();
    useUI.getState().dismissPersistentToasts();
    set((state) => ({
      isAuthenticated: false,
      operator: "",
      role: "auditor",
      tokenType: null,
      session: null,
      sessionResolution: "anonymous",
      authEpoch: state.authEpoch + 1,
      logoutPending: false,
      logoutUnknown: false,
      logoutError: null,
    }));
  },
}));
