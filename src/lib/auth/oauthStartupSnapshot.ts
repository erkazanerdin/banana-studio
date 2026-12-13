export type OAuthStartupSnapshot = {
  code?: string;
  hasAuthError: boolean;
  hasImplicitCallback: boolean;
};

declare global {
  interface Window {
    __ATOMIC_OAUTH_STARTUP__?: OAuthStartupSnapshot;
  }
}

/** Capture the short-lived PKCE code before the asynchronous app bootstrap. */
export const captureOAuthStartupSnapshot = (): void => {
  if (window.__ATOMIC_OAUTH_STARTUP__) return;
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  window.__ATOMIC_OAUTH_STARTUP__ = {
    code: url.searchParams.get('code') || undefined,
    hasAuthError: ['error', 'error_code', 'error_description'].some(key => url.searchParams.has(key)),
    hasImplicitCallback: fragment.has('access_token') || fragment.has('error_description'),
  };
};

export const getOAuthStartupSnapshot = (): OAuthStartupSnapshot | undefined => window.__ATOMIC_OAUTH_STARTUP__;

export const clearOAuthStartupSnapshot = (): void => {
  delete window.__ATOMIC_OAUTH_STARTUP__;
};
