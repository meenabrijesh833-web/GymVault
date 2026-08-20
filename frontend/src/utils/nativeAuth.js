// Native (Capacitor) Google OAuth via the system browser + custom-scheme deep link.
// The web build never imports the native plugins at runtime because startNativeGoogleAuth /
// registerNativeAuthListener are only invoked when isNativeApp() is true.
import { getApiOrigin, isNativeApp } from './apiUrl';

let listenerRegistered = false;

export const startNativeGoogleAuth = async (mode = 'login') => {
  const normalizedMode = mode === 'signup' ? 'signup' : 'login';
  const origin = getApiOrigin();
  const url = `${origin}/api/auth/google?mode=${normalizedMode}&client=native`;
  const { Browser } = await import('@capacitor/browser');
  await Browser.open({ url });
};

const parseDeepLink = (rawUrl) => {
  try {
    const parsed = new URL(rawUrl);
    // Scheme URLs look like tech.gymvault.app://login?oauth_bootstrap_token=...
    const target = String(parsed.host || parsed.pathname || '').replace(/^\/+/, '').toLowerCase();
    return { target, params: parsed.searchParams };
  } catch (_err) {
    return null;
  }
};

// handlers: { onBootstrapToken(token), onSignup(params), onError(code, mode) }
export const registerNativeAuthListener = (handlers = {}) => {
  if (!isNativeApp() || listenerRegistered) return () => {};
  listenerRegistered = true;

  let removeFn = () => {};
  import('@capacitor/app').then(({ App }) => {
    App.addListener('appUrlOpen', ({ url }) => {
      const parsed = parseDeepLink(url);
      if (!parsed) return;

      import('@capacitor/browser').then(({ Browser }) => Browser.close().catch(() => {})).catch(() => {});

      const { target, params } = parsed;
      const mode = target === 'signup' ? 'signup' : 'login';
      const error = String(params.get('auth_error') || '').trim();
      const bootstrapToken = String(params.get('oauth_bootstrap_token') || '').trim();
      const signupToken = String(params.get('google_signup_token') || '').trim();

      if (error) {
        handlers.onError?.(error, mode);
        return;
      }
      if (signupToken) {
        handlers.onSignup?.(params);
        return;
      }
      if (bootstrapToken) {
        handlers.onBootstrapToken?.(bootstrapToken);
      }
    }).then((handle) => {
      removeFn = () => handle.remove();
    });
  }).catch(() => {});

  return () => {
    listenerRegistered = false;
    removeFn();
  };
};
