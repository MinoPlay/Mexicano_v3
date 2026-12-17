import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getDeployId, slugifyBranch, nsPrefix, getCacheName, isOwnCache, installStorageNamespace,
} from '../../js/deploy-env.js';
import * as deploy from '../../js/deploy-env.js';
import { shouldHandleRequest } from '../../js/sw-fetch.js';

describe('getDeployId', () => {
  it('main paths → empty id', () => {
    expect(getDeployId('/Mexicano_v3/')).toBe('');
    expect(getDeployId('/Mexicano_v3/index.html')).toBe('');
    expect(getDeployId('/')).toBe('');
  });
  it('preview paths → slug', () => {
    expect(getDeployId('/Mexicano_v3/preview/feature-limits/')).toBe('feature-limits');
    expect(getDeployId('/Mexicano_v3/preview/feature-limits/sw.js')).toBe('feature-limits');
  });
});

describe('slugifyBranch', () => {
  it('lowercases and replaces unsafe chars', () => {
    expect(slugifyBranch('feature/limits')).toBe('feature-limits');
    expect(slugifyBranch('Supabase_POC')).toBe('supabase-poc');
  });
});

describe('nsPrefix / cache names', () => {
  it('nsPrefix', () => {
    expect(nsPrefix('')).toBe('');
    expect(nsPrefix('x')).toBe('preview-x:');
  });
  it('getCacheName', () => {
    expect(getCacheName(97, '')).toBe('mexicano-v97');
    expect(getCacheName(97, 'x')).toBe('mexicano-x-v97');
  });
  it('isOwnCache', () => {
    expect(isOwnCache('mexicano-v96', '')).toBe(true);
    expect(isOwnCache('mexicano-x-v96', '')).toBe(false);
    expect(isOwnCache('mexicano-x-v96', 'x')).toBe(true);
    expect(isOwnCache('mexicano-v96', 'x')).toBe(false);
    expect(isOwnCache('mexicano-xy-v1', 'x')).toBe(false);
  });
});

// Minimal Storage look-alike: methods + length getter on the prototype (like DOM Storage).
class FakeStorage {
  constructor() { this._m = new Map(); }
  getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }
  setItem(k, v) { this._m.set(k, String(v)); }
  removeItem(k) { this._m.delete(k); }
  key(i) { return [...this._m.keys()][i] ?? null; }
  clear() { this._m.clear(); }
  get length() { return this._m.size; }
}

describe('installStorageNamespace', () => {
  let uninstall = null;
  let localStorage;
  let sessionStorage;
  beforeEach(() => { localStorage = new FakeStorage(); sessionStorage = new FakeStorage(); });
  afterEach(() => { uninstall?.(); uninstall = null; });

  it('no-op for main (empty id)', () => {
    uninstall = installStorageNamespace(FakeStorage.prototype, '');
    localStorage.setItem('a', '1');
    uninstall(); uninstall = null;
    expect(localStorage.getItem('a')).toBe('1');
  });

  it('prefixes keys and hides other namespaces', () => {
    localStorage.setItem('mexicano_theme', 'dark');
    uninstall = installStorageNamespace(FakeStorage.prototype, 'x');
    localStorage.setItem('a', '1');
    expect(localStorage.getItem('a')).toBe('1');
    expect(localStorage.getItem('mexicano_theme')).toBe(null);
    expect(localStorage.length).toBe(1);
    expect(localStorage.key(0)).toBe('a');
    expect(localStorage.key(1)).toBe(null);
    localStorage.clear();
    expect(localStorage.length).toBe(0);
    uninstall(); uninstall = null;
    expect(localStorage.getItem('mexicano_theme')).toBe('dark');
    expect(localStorage.getItem('preview-x:a')).toBe(null);
  });

  it('stores under raw prefixed key and removeItem works', () => {
    uninstall = installStorageNamespace(FakeStorage.prototype, 'x');
    sessionStorage.setItem('s', '2');
    localStorage.setItem('b', '3');
    localStorage.removeItem('b');
    uninstall(); uninstall = null;
    expect(sessionStorage.getItem('preview-x:s')).toBe('2');
    expect(localStorage.getItem('preview-x:b')).toBe(null);
  });
});

describe('shouldHandleRequest scope isolation', () => {
  const req = (url) => ({ method: 'GET', url });
  it('main SW skips preview requests', () => {
    expect(shouldHandleRequest(req('https://o/Mexicano_v3/preview/x/app.js'), 'https://o', '/Mexicano_v3/')).toBe(false);
  });
  it('preview SW handles own requests', () => {
    expect(shouldHandleRequest(req('https://o/Mexicano_v3/preview/x/app.js'), 'https://o', '/Mexicano_v3/preview/x/')).toBe(true);
  });
  it('main SW handles main requests', () => {
    expect(shouldHandleRequest(req('https://o/Mexicano_v3/js/app.js'), 'https://o', '/Mexicano_v3/')).toBe(true);
  });

  it('distinguishes production desktop, a preview named desktop and its desktop UI', () => {
    const root = '/Mexicano_v3/';
    const preview = `${root}preview/desktop/`;
    const desktop = `${root}desktop/`;
    expect([
      shouldHandleRequest(req(`https://o${desktop}js/app.js`), 'https://o', `${root}sw.js`),
      shouldHandleRequest(req(`https://o${desktop}js/app.js`), 'https://o', `${desktop}sw.js`),
      shouldHandleRequest(req(`https://o${preview}desktop/js/app.js`), 'https://o', `${preview}sw.js`),
      shouldHandleRequest(req(`https://o${preview}js/app.js`), 'https://o', `${desktop}sw.js`),
    ]).toEqual([false, true, false, false]);
    expect(getCacheName(145, '', true)).toBe('mexicano-ui:desktop-v145');
    expect(getCacheName(145, 'desktop')).toBe('mexicano-desktop-v145');
    expect(isOwnCache('mexicano-ui:desktop-v144', '', true)).toBe(true);
    expect(isOwnCache('mexicano-desktop-v144', '', true)).toBe(false);
  });

  it('lets the desktop worker use shared files but never the other app shell or preview assets', () => {
    const scope = '/Mexicano_v3/desktop/sw.js';
    const canCache = (path, mode) => shouldHandleRequest(
      { method: 'GET', url: `https://o/Mexicano_v3/${path}`, mode }, 'https://o', scope,
    );
    expect(canCache('js/app.js', 'cors')).toBe(true);
    expect(canCache('css/variables.css', 'no-cors')).toBe(true);
    expect(canCache('index.html', 'navigate')).toBe(false);
    expect(canCache('js/app.js', 'navigate')).toBe(false);
    expect(canCache('preview/other/js/app.js', 'cors')).toBe(false);
  });
});

describe('UI pairing', () => {
  it('shares the poster dismissal between UIs without sharing it between deployments', () => {
    const local = new FakeStorage();
    const key = 'holiday_poster_2026_dismissed';
    const uninstall = installStorageNamespace(FakeStorage.prototype, 'winter', { desktop: true, local });
    try {
      local.setItem(key, '1');
      expect(local.getItem(key)).toBe('1');
    } finally {
      uninstall();
    }
    expect(local.getItem('preview-winter:holiday_poster_2026_dismissed')).toBe('1');
    expect(local.getItem(key)).toBeNull();
    expect(deploy.authEventKey({
      storageArea: globalThis.localStorage,
      key: 'preview-winter:holiday_poster_2026_dismissed',
    }, 'winter')).toBeNull();
  });

  it('shares local auth within the deployment but does not enumerate, clear or share local UI preferences', () => {
    const local = new FakeStorage();
    const session = new FakeStorage();
    local.setItem('preview-desktop:mexicano_supabase_session', 'login');
    local.setItem('preview-desktop:mexicano_theme', 'dark');
    const uninstall = installStorageNamespace(FakeStorage.prototype, 'desktop', { desktop: true, local });
    try {
      expect(local.getItem('mexicano_supabase_session')).toBe('login');
      expect(local.getItem('mexicano_theme')).toBeNull();
      expect(session.getItem('mexicano_supabase_session')).toBeNull();
      local.setItem('mexicano_theme', 'light');
      expect(local.length).toBe(1);
      expect(local.key(0)).toBe('mexicano_theme');
      local.clear();
      expect(local.getItem('mexicano_supabase_session')).toBe('login');
      local.removeItem('mexicano_supabase_session');
    } finally {
      uninstall();
    }
    expect(local.getItem('preview-desktop:mexicano_supabase_session')).toBeNull();
    expect(local.getItem('preview-desktop:mexicano_theme')).toBe('dark');
  });

  it('links to the paired home in the same deployment, without copying callbacks or routes', () => {
    expect(deploy.pairedUiHome('/Mexicano_v3/preview/desktop/index.html')).toBe('/Mexicano_v3/preview/desktop/desktop/');
    expect(deploy.pairedUiHome('/Mexicano_v3/preview/desktop/desktop/index.html')).toBe('/Mexicano_v3/preview/desktop/');
    expect(deploy.pairedUiHome('/')).toBe('/desktop/');
  });
});

describe('refreshApp only clears own-deploy caches', () => {
  it('main (jsdom path /) keeps preview caches', async () => {
    const { refreshApp } = await import('../../js/version.js');
    const deleted = [];
    globalThis.caches = {
      keys: async () => ['mexicano-v96', 'mexicano-x-v96', 'other'],
      delete: async (k) => { deleted.push(k); return true; },
    };
    const reload = vi.fn();
    const origLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...origLocation, pathname: '/', reload } });
    try {
      await refreshApp();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: origLocation });
      delete globalThis.caches;
    }
    expect(deleted).toEqual(['mexicano-v96']);
    expect(reload).toHaveBeenCalled();
  });
});
