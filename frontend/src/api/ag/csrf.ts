/**
 * CSRF token access for the Antigravity WebView environment.
 *
 * WebCacheManager (Android) injects before any bundle runs:
 *   window.__APP_CONFIG__ = {productName:"antigravity", csrfToken:"...", appVersion:"...", devMode:false}
 * The stock UI falls back to the `csrfToken=` cookie; we mirror both paths.
 */

export function getCsrfToken(): string {
  try {
    const fromConfig = (window as any)?.__APP_CONFIG__?.csrfToken;
    if (fromConfig) return String(fromConfig);
    const cookie = document.cookie
      .split('; ')
      .find((c) => c.startsWith('csrfToken='))
      ?.split('=')[1];
    return cookie ?? '';
  } catch {
    return '';
  }
}

export function getAppVersion(): string {
  try {
    return String((window as any)?.__APP_CONFIG__?.appVersion ?? '');
  } catch {
    return '';
  }
}
