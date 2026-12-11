/**
 * Antigravity Language Server auth adapter.
 *
 * Mirrors the stock mobile client's auth flow:
 *   HasAuthToken -> GetAuthStatus -> (Login = long-poll while the user
 *   completes Google OAuth in a Chrome Custom Tab opened natively via the
 *   core's `ANTIGRAVITY_OPEN_URL:` stdout marker) -> GetUserStatus.
 *
 * The deep link `antigravity://auth-success` returns the user to the app;
 * DeepLinkHandler then reloads the WebView and the router guard re-checks
 * auth status here.
 */
import { lsUnary, LsError } from './ls';

export interface LsAuthState {
  authenticated: boolean;
  uiMessage?: string;
  /** Core could not open a browser itself: open this URL manually. */
  headlessAuthUrl?: string;
}

export interface LsUserInfo {
  email: string;
  name: string;
  avatarUrl?: string;
}

function readAuthResult(r: any): LsAuthState {
  const ar = r?.authResult ?? r?.auth_result ?? {};
  return {
    authenticated: !!ar.hasValidAuth,
    uiMessage: ar.uiMessage || ar.generalError?.reason || undefined,
    headlessAuthUrl: ar.headlessAuthRequired?.authUrl || undefined,
  };
}

/** Retry wrapper: the WebView can boot before the core server is listening. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 30, delayMs = 500): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      // Only retry on network/5xx-style failures, not on auth rejections.
      if (e instanceof LsError && !['unavailable', 'unauthenticated', 'internal'].includes(e.code) && String(e.code).match(/^[0-9]+$/) === null && e.code !== '14' && e.code !== '2' && e.code !== '13') {
        throw e;
      }
      await new Promise((res) => setTimeout(res, delayMs));
    }
  }
  throw lastErr;
}

/** Quick token presence check (cheap, used for boot gating). */
export async function lsHasAuthToken(): Promise<boolean> {
  try {
    const r = await withRetry(() => lsUnary('HasAuthToken', {}));
    return !!r?.hasToken;
  } catch {
    return false;
  }
}

/** Full validation: has the stored token been accepted by the backend. */
export async function lsGetAuthStatus(): Promise<LsAuthState> {
  try {
    const r = await withRetry(() => lsUnary('GetAuthStatus', {}));
    return readAuthResult(r);
  } catch {
    return { authenticated: false };
  }
}

/**
 * Start the Google sign-in flow. Long-running: resolves after the user
 * completes (or aborts) OAuth in the browser. While pending, the core prints
 * `ANTIGRAVITY_OPEN_URL:<url>` on stdout and the Android service opens a
 * Chrome Custom Tab automatically.
 */
export async function lsLogin(): Promise<LsAuthState> {
  const r = await lsUnary('Login', {
    isGcpTos: false,
    additionalScopes: [],
  });
  return readAuthResult(r);
}

/** Sign out of the backend (drops the stored token). */
export async function lsLogout(): Promise<void> {
  try {
    await lsUnary('AuthLogout', {});
  } catch {
    /* local sign-out proceeds regardless */
  }
}

/** Signed-in Google account identity. */
export async function lsGetUserStatus(): Promise<LsUserInfo> {
  const r = await withRetry(() => lsUnary('GetUserStatus', {}));
  const us = r?.userStatus ?? r?.user_status ?? {};
  const email = String(us.email || '');
  const name = String(us.name || '');
  return {
    email,
    name: name && name !== 'unknown' ? name : (email ? email.split('@')[0] : 'unknown'),
    avatarUrl: us.avatarUrl || us.picture || undefined,
  };
}
