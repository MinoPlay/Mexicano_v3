export const ANDROID_AUTH_REDIRECT_URL =
  'io.github.minoplay.mexicano://auth';

export function isNativeApp() {
  const capacitor = globalThis.Capacitor;
  return typeof capacitor?.isNativePlatform === 'function'
    ? capacitor.isNativePlatform()
    : capacitor?.getPlatform?.() === 'android';
}

export function supportsServiceWorker() {
  return !isNativeApp()
    && typeof navigator !== 'undefined'
    && 'serviceWorker' in navigator;
}

export function supportsWebPush() {
  return !isNativeApp()
    && supportsServiceWorker()
    && typeof globalThis.PushManager !== 'undefined'
    && typeof globalThis.Notification !== 'undefined';
}

export function getPushUnavailableMessage() {
  return isNativeApp()
    ? 'Push notifications are not yet available in the Android APK. Use the browser PWA for Web Push.'
    : 'Push notifications are not supported in this browser.';
}

export function getAuthRedirectUrl() {
  if (isNativeApp()) return ANDROID_AUTH_REDIRECT_URL;
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}`;
}

export async function registerNativeDeepLinkHandler(handler) {
  if (!isNativeApp()) return async () => {};
  const app = globalThis.Capacitor?.Plugins?.App;
  if (!app?.addListener) {
    throw new Error('Capacitor App plugin is unavailable.');
  }

  const registration = await app.addListener('appUrlOpen', ({ url }) => handler(url));
  if (typeof app.getLaunchUrl === 'function') {
    const launch = await app.getLaunchUrl();
    if (launch?.url) handler(launch.url);
  }
  return async () => {
    if (typeof registration?.remove === 'function') await registration.remove();
  };
}
