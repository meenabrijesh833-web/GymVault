const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

// Native app shell (Capacitor) loads from capacitor://localhost or https://localhost,
// so it must call the production backend directly rather than a relative/localhost origin.
const NATIVE_API_ORIGIN = 'https://gymvault-earv.onrender.com';

const normalizeConfiguredOrigin = (value) => String(value || '').trim().replace(/\/+$/, '');

const isNativeRuntime = () => {
  if (typeof window === 'undefined') return false;
  const cap = window.Capacitor;
  if (cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : cap.isNative)) {
    return true;
  }
  const protocol = String(window.location?.protocol || '').toLowerCase();
  return protocol === 'capacitor:' || protocol === 'ionic:';
};

export const isNativeApp = () => isNativeRuntime();

export const getApiOrigin = () => {
  const configured = normalizeConfiguredOrigin(import.meta.env.VITE_API_URL);
  const forceDirectApi = String(import.meta.env.VITE_FORCE_DIRECT_API || '').trim().toLowerCase() === 'true';

  if (isNativeRuntime()) {
    return configured || NATIVE_API_ORIGIN;
  }

  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    if (LOCAL_HOSTS.includes(hostname)) {
      return configured || `${protocol}//${hostname}:5000`;
    }

    if (forceDirectApi && configured) {
      return configured;
    }

    return '';
  }

  return configured || '';
};

export const buildApiUrl = (path = '') => {
  const normalizedPath = String(path || '').startsWith('/') ? String(path || '') : `/${String(path || '')}`;
  const apiOrigin = getApiOrigin();
  return apiOrigin ? `${apiOrigin}${normalizedPath}` : normalizedPath;
};