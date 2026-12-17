type AdminFetch = typeof fetch;

type AdminAuthLifecycleState = {
  epoch: number;
  writeRevision: number;
  logoutPending: boolean;
  readsBlocked: boolean;
  nativeFetch: AdminFetch | null;
  installed: boolean;
};

type AdminAuthWindow = Window & typeof globalThis & {
  __nexionAdminAuthLifecycleV1?: AdminAuthLifecycleState;
};

const serverState: AdminAuthLifecycleState = {
  epoch: 0,
  writeRevision: 0,
  logoutPending: false,
  readsBlocked: false,
  nativeFetch: null,
  installed: false,
};

export const ADMIN_AUDIT_WRITE_EVENT = "admin:audit-write-completed";

export function adminWriteRevision() {
  return lifecycleState().writeRevision;
}

const ADMIN_WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// Every page with live messages asks for a connection ticket; it changes no data.
const REALTIME_TICKET_PATH = "/api/admin/content/conversations/realtime-ticket";
const ADMIN_SESSION_FAILURE_CODES = new Set([
  "ADMIN_AUTH_REQUIRED",
  "ADMIN_SESSION_INVALID",
  "AUTH_REQUIRED",
  "LOGIN_REQUIRED",
  "UNAUTHORIZED",
]);

export class AdminLogoutAbortError extends Error {
  constructor() {
    super("ADMIN_LOGOUT_IN_PROGRESS");
    this.name = "AdminLogoutAbortError";
  }
}

export class AdminAuthEpochChangedError extends Error {
  constructor() {
    super("ADMIN_AUTH_EPOCH_CHANGED");
    this.name = "AdminAuthEpochChangedError";
  }
}

function lifecycleState(): AdminAuthLifecycleState {
  if (typeof window === "undefined") return serverState;
  const target = window as AdminAuthWindow;
  target.__nexionAdminAuthLifecycleV1 ??= {
    epoch: 0,
    writeRevision: 0,
    logoutPending: false,
    readsBlocked: false,
    nativeFetch: null,
    installed: false,
  };
  return target.__nexionAdminAuthLifecycleV1;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit) {
  if (init?.method) return init.method.toUpperCase();
  return input instanceof Request ? input.method.toUpperCase() : "GET";
}

function adminApiPath(input: RequestInfo | URL) {
  const value = typeof input === "string" || input instanceof URL ? input.toString() : input.url;
  const url = new URL(value, window.location.href);
  return url.origin === window.location.origin && url.pathname.startsWith("/api/admin/") ? url.pathname : undefined;
}

function adminReadPath(input: RequestInfo | URL, init?: RequestInit) {
  const method = requestMethod(input, init);
  if (method !== "GET" && method !== "HEAD") return undefined;
  return adminApiPath(input);
}

async function observeAdminWrite(
  nativeFetch: AdminFetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  onUnauthorized: () => void,
) {
  const epoch = lifecycleState().epoch;
  const response = await nativeFetch(input, init);
  if (response.status !== 401) return response;

  // Keep the original envelope available for the caller's command verdict.
  const rejection = await response.clone().json().catch(() => null) as { code?: unknown; message?: unknown } | null;
  const code = typeof rejection?.code === "string" ? rejection.code : rejection?.message;
  if (typeof code === "string" && ADMIN_SESSION_FAILURE_CODES.has(code)
    && epoch === lifecycleState().epoch && adminAuthActivityAllowed()) {
    onUnauthorized();
  }
  return response;
}

async function guardedAdminRead(
  nativeFetch: AdminFetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  onUnauthorized: (() => void) | undefined,
) {
  const state = lifecycleState();
  // During logout verification only the session probe may pass the gate.
  const verifying = state.logoutPending && !state.readsBlocked && adminReadPath(input, init) === "/api/admin/auth/session";
  if (state.logoutPending && !verifying) throw new AdminLogoutAbortError();
  if (state.readsBlocked) throw new AdminAuthEpochChangedError();
  const requestEpoch = state.epoch;
  const signals: AbortSignal[] = [];
  if (input instanceof Request) signals.push(input.signal);
  if (init?.signal) signals.push(init.signal);
  const signal = signals.length === 0
    ? undefined
    : signals.length === 1
      ? signals[0]
      : AbortSignal.any(signals);

  const response = await nativeFetch(input, { ...init, signal });
  if (requestEpoch !== state.epoch || state.readsBlocked || (state.logoutPending && !verifying)) {
    // Let the browser transport consume and settle the real HTTP response.
    // The synthetic response is an explicit business-layer stale result: old
    // success/auth-failure data cannot be parsed or published, while DevTools records
    // the underlying request as completed rather than ERR_ABORTED.
    await response.arrayBuffer();
    return new Response(JSON.stringify({
      code: 409,
      message: "ADMIN_AUTH_EPOCH_CHANGED",
      data: null,
    }), {
      status: 409,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-nexion-admin-auth-stale": "1",
      },
    });
  }
  if (response.status === 401) onUnauthorized?.();
  return response;
}

/** The bank manual recovery flow owns a local 401 transition and still needs the epoch guard. */
export function fetchAdminReadWithLocalAuth(input: RequestInfo | URL, init?: RequestInit) {
  const nativeFetch = lifecycleState().nativeFetch;
  return nativeFetch && adminReadPath(input, init) ? guardedAdminRead(nativeFetch, input, init, undefined) : fetch(input, init);
}

/**
 * Guards same-origin admin reads and delegates expired write sessions to the shell.
 * Login/logout mutations still use the native fetch path, so a failed server
 * revocation can be retried with the original credential. Logout never aborts
 * an already-issued network request; its late result loses authority by epoch.
 */
export function installAdminAuthFetchLifecycle(onUnauthorized: () => void) {
  if (typeof window === "undefined") return;
  const state = lifecycleState();
  if (state.installed) return;
  state.nativeFetch = window.fetch.bind(window);
  const nativeFetch = state.nativeFetch;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const path = adminReadPath(input, init);
    if (path) {
      // The shell resolves auth/session (including anonymous bootstrap) itself.
      return guardedAdminRead(nativeFetch, input, init, path.startsWith("/api/admin/auth/") ? undefined : onUnauthorized);
    }
    if (ADMIN_WRITE_METHODS.has(requestMethod(input, init))) {
      const writePath = adminApiPath(input);
      if (writePath && !writePath.startsWith("/api/admin/auth/")) {
        const epoch = state.epoch;
        return observeAdminWrite(nativeFetch, input, init, onUnauthorized).finally(() => {
          // Even a lost response can mean the server committed the write.
          if (writePath !== REALTIME_TICKET_PATH) state.writeRevision += 1;
          if (writePath.startsWith("/api/admin/platform/audit/") && adminReadCurrent(epoch)) {
            window.dispatchEvent(new Event(ADMIN_AUDIT_WRITE_EVENT));
          }
        });
      }
    }
    return nativeFetch(input, init);
  }) as AdminFetch;
  state.installed = true;
}

export function beginAdminLogout() {
  const state = lifecycleState();
  if (state.logoutPending) return;
  // Invalidate pre-logout reads even if verification later cancels logout.
  state.epoch += 1;
  state.logoutPending = true;
  state.readsBlocked = true;
}

export function beginAdminLogoutVerification() {
  const state = lifecycleState();
  if (state.logoutPending) state.readsBlocked = false;
}

/** Snapshot used by full-envelope session readers, including body parsing. */
export function adminAuthLifecycleEpoch() {
  return lifecycleState().epoch;
}

export function adminAuthActivityAllowed() {
  const state = lifecycleState();
  return !state.logoutPending && !state.readsBlocked;
}

/** Recheck after consuming the body, before publishing shared read results. */
export function adminReadCurrent(epoch: number) {
  return epoch === adminAuthLifecycleEpoch() && adminAuthActivityAllowed();
}

export function cancelAdminLogout() {
  const state = lifecycleState();
  state.logoutPending = false;
  state.readsBlocked = false;
}

export function completeAdminLogout() {
  const state = lifecycleState();
  state.logoutPending = false;
  state.readsBlocked = true;
  state.epoch += 1;
}

export function renewAdminAuthLifecycle() {
  const state = lifecycleState();
  state.logoutPending = false;
  state.readsBlocked = false;
  state.epoch += 1;
}
