import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../../js/store.js';
import { captureAuthSessionFromUrl } from '../../js/services/supabase.js';
import {
  getAuthRedirectUrl,
  getPushUnavailableMessage,
  isNativeApp,
  registerNativeDeepLinkHandler,
  supportsServiceWorker,
  supportsWebPush,
} from '../../js/services/platform.js';

describe('Capacitor runtime platform', () => {
  beforeEach(() => {
    Store.clearSupabaseSession();
    window.history.replaceState(null, '', '/Mexicano_v3/#/settings');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {},
    });
    Object.defineProperty(navigator, 'PushManager', {
      configurable: true,
      value: function PushManager() {},
    });
    vi.stubGlobal('PushManager', function PushManager() {});
    vi.stubGlobal('Notification', function Notification() {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves browser PWA capabilities', () => {
    vi.stubGlobal('Capacitor', { getPlatform: () => 'web', isNativePlatform: () => false });

    expect(isNativeApp()).toBe(false);
    expect(supportsServiceWorker()).toBe(true);
    expect(getAuthRedirectUrl()).toBe(`${window.location.origin}/Mexicano_v3/`);
  });

  it('selects explicit Android capabilities and redirect URL', () => {
    vi.stubGlobal('Capacitor', {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      Plugins: {},
    });

    expect(isNativeApp()).toBe(true);
    expect(supportsServiceWorker()).toBe(false);
    expect(supportsWebPush()).toBe(false);
    expect(getAuthRedirectUrl()).toBe(
      'io.github.minoplay.mexicano://auth',
    );
    expect(getPushUnavailableMessage()).toBe(
      'Push notifications are not yet available in the Android APK. Use the browser PWA for Web Push.',
    );
  });

  it('captures a native deep-link token fragment without navigating the WebView', () => {
    const callback =
      'io.github.minoplay.mexicano://auth' +
      '#access_token=native-token&refresh_token=native-refresh&expires_in=900&token_type=bearer';

    expect(captureAuthSessionFromUrl(callback)).toBe(true);
    expect(Store.getSupabaseSession()).toMatchObject({
      access_token: 'native-token',
      refresh_token: 'native-refresh',
      token_type: 'bearer',
    });
    expect(window.location.hash).toBe('#/settings');
  });

  it('registers Android app URL callbacks only in the native shell', async () => {
    let callback;
    const remove = vi.fn();
    vi.stubGlobal('Capacitor', {
      getPlatform: () => 'android',
      isNativePlatform: () => true,
      Plugins: {
        App: {
          addListener: vi.fn(async (name, handler) => {
            callback = handler;
            return { remove };
          }),
        },
      },
    });
    const handler = vi.fn();

    const cleanup = await registerNativeDeepLinkHandler(handler);
    callback({ url: 'com.minoplay.mexicano://auth#access_token=test' });

    expect(handler).toHaveBeenCalledWith(
      'com.minoplay.mexicano://auth#access_token=test',
    );
    await cleanup();
    expect(remove).toHaveBeenCalledOnce();
  });
});
