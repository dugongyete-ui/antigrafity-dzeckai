// Auth API backed by the Antigravity Language Server (Google OAuth via the
// native Chrome Custom Tab flow). Signatures match the upstream Manus
// frontend so pages/components stay untouched.
//
// Flow (identical to the stock Antigravity mobile client):
//   HasAuthToken -> GetAuthStatus -> Login (long-poll, browser opens
//   natively via the core's ANTIGRAVITY_OPEN_URL stdout marker) ->
//   GetUserStatus (cached as the local user profile).

import { lsHasAuthToken, lsGetAuthStatus, lsLogin, lsLogout, lsGetUserStatus } from './ag/authLS';

export type UserRole = 'admin' | 'user';

export interface User {
  id: string;
  email: string;
  fullname: string;
  role: UserRole;
  avatar_url?: string;
  created_at?: string;
  updated_at?: string;
}

export interface LoginRequest { email: string; password: string; }
export interface RegisterRequest { email: string; password: string; fullname?: string; }
export interface LoginResponse { access_token: string; refresh_token?: string; token_type?: string; user: User; }
export interface RegisterResponse { user: User; }
export interface ChangePasswordRequest { current_password: string; new_password: string; }
export interface ChangeFullnameRequest { fullname: string; }
export interface RefreshTokenRequest { refresh_token: string; }
export interface RefreshTokenResponse { access_token: string; refresh_token?: string; }
export interface AuthStatusResponse { authenticated: boolean; user?: User | null; }
export interface AccessTokenRequest {}
export interface AccessTokenResponse { token: string; }
export interface SendVerificationCodeRequest { email: string; }
export interface ResetPasswordRequest { email: string; code: string; new_password: string; }

const LOCAL_TOKEN_KEY = 'dzeck_auth_token';
const LOCAL_USER_KEY = 'dzeck_local_user';

function lsUserToUser(info: { email: string; name: string; avatarUrl?: string }): User {
  const email = info.email || 'unknown@invalid';
  return {
    id: email,
    email,
    fullname: info.name || email.split('@')[0],
    role: 'user',
    avatar_url: info.avatarUrl,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function cacheUser(user: User): void {
  try { localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user)); } catch { /* ignore */ }
}

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY);
    if (raw) return JSON.parse(raw) as User;
  } catch { /* ignore */ }
  return null;
}

/**
 * Real auth check against the language server. Cached briefly so the router
 * guard does not fire an RPC on every navigation.
 */
let authStatusCache: AuthStatusResponse | null = null;
let authStatusCacheAt = 0;

export async function getAuthStatus(force = false): Promise<AuthStatusResponse> {
  const now = Date.now();
  if (!force && authStatusCache && now - authStatusCacheAt < 15_000) {
    return authStatusCache;
  }
  const hasToken = await lsHasAuthToken();
  if (!hasToken) {
    authStatusCache = { authenticated: false, user: null };
    authStatusCacheAt = now;
    return authStatusCache;
  }
  const state = await lsGetAuthStatus();
  if (!state.authenticated) {
    authStatusCache = { authenticated: false, user: null };
    authStatusCacheAt = now;
    return authStatusCache;
  }
  const user = await fetchUser();
  authStatusCache = { authenticated: true, user };
  authStatusCacheAt = now;
  return authStatusCache;
}

export function invalidateAuthStatusCache(): void {
  authStatusCache = null;
  authStatusCacheAt = 0;
}

async function fetchUser(): Promise<User> {
  const info = await lsGetUserStatus();
  const user = lsUserToUser(info);
  cacheUser(user);
  return user;
}

/**
 * Google sign-in. Starts the LS Login flow — the browser opens natively
 * (Custom Tab). Resolves once OAuth completes. If the core cannot open a
 * browser itself it returns an authUrl the caller should navigate to.
 */
export async function login(_request?: Partial<LoginRequest>): Promise<LoginResponse> {
  invalidateAuthStatusCache();
  const state = await lsLogin();
  if (!state.authenticated) {
    if (state.headlessAuthUrl) {
      // Core could not open a browser: trigger the native Custom Tab via
      // the WebView URL router (external https -> Custom Tab).
      window.location.href = state.headlessAuthUrl;
      throw new Error('auth_pending');
    }
    throw new Error(state.uiMessage || 'Login failed or was cancelled');
  }
  const user = await fetchUser();
  try { localStorage.setItem(LOCAL_TOKEN_KEY, 'google-auth'); } catch { /* ignore */ }
  authStatusCache = { authenticated: true, user };
  authStatusCacheAt = Date.now();
  return { access_token: 'google-auth', token_type: 'bearer', user };
}

export async function register(_request: RegisterRequest): Promise<RegisterResponse> {
  throw new Error('Registration is handled by Google sign-in');
}

export async function changePassword(_request: ChangePasswordRequest): Promise<{}> {
  throw new Error('Password is managed by your Google account');
}

export async function changeFullname(request: ChangeFullnameRequest): Promise<User> {
  const cached = readCachedUser();
  const user = cached ? { ...cached, fullname: request.fullname } : { id: 'unknown', email: 'unknown', fullname: request.fullname, role: 'user' as UserRole };
  cacheUser(user);
  return user;
}

export async function getCurrentUser(): Promise<User> {
  const cached = readCachedUser();
  if (cached) return cached;
  const status = await getAuthStatus();
  if (status.authenticated && status.user) return status.user;
  throw new Error('Not signed in');
}

export async function getUser(_userId: string): Promise<User> {
  return getCurrentUser();
}

export async function deactivateUser(_userId: string): Promise<{}> { return {}; }
export async function activateUser(_userId: string): Promise<{}> { return {}; }

export async function refreshToken(_request: RefreshTokenRequest): Promise<RefreshTokenResponse> {
  const status = await getAuthStatus(true);
  if (!status.authenticated) throw new Error('Session expired');
  return { access_token: 'google-auth' };
}

export async function logout(): Promise<{}> {
  invalidateAuthStatusCache();
  await lsLogout();
  clearStoredTokens();
  try { localStorage.removeItem(LOCAL_USER_KEY); } catch { /* ignore */ }
  return {};
}

export async function sendVerificationCode(_request: SendVerificationCodeRequest): Promise<{}> { throw new Error('unavailable'); }
export async function resetPassword(_request: ResetPasswordRequest): Promise<{}> { throw new Error('unavailable'); }

export function setAuthToken(_token: string): void { /* handled by the language server */ }
export function clearAuthToken(): void { /* handled by the language server */ }

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(LOCAL_TOKEN_KEY);
  } catch { return null; }
}

export function storeToken(_token: string): void {
  try { localStorage.setItem(LOCAL_TOKEN_KEY, 'google-auth'); } catch { /* ignore */ }
}

export function storeRefreshToken(_refreshToken: string): void { /* no-op */ }

export function getStoredRefreshToken(): string | null { return null; }

export function clearStoredTokens(): void {
  try { localStorage.removeItem(LOCAL_TOKEN_KEY); } catch { /* ignore */ }
}

export function initializeAuth(): void { /* deferred to getAuthStatus */ }
