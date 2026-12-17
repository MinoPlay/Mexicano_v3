import './storage-ns-init.js'; // must stay first: namespaces storage for previews
import { Router } from './router.js';
import { Store } from './store.js';
import { resyncPushSubscription } from './services/push.js';
import { showToast } from './components/toast.js';
import { pullForRoute } from './services/backend.js';
import { getOnboardingStep, showOnboardingDialog } from './components/onboarding-dialog.js';
import { captureAuthSessionFromUrl, invalidateReadCache } from './services/supabase.js';
import { Cache } from './cache.js';
import { authEventKey, currentDeployId, isDesktopPath } from './deploy-env.js';
import { createRouteLoader } from './services/route-loader.js';
import { perfStart } from './services/perf.js';
import {
  registerNativeDeepLinkHandler,
  supportsServiceWorker,
} from './services/platform.js';

const CHRISTMAS_THEME_ENABLED = true;
document.documentElement.toggleAttribute('data-christmas-theme', CHRISTMAS_THEME_ENABLED);
if (CHRISTMAS_THEME_ENABLED) {
  const snow = document.createElement('div');
  snow.className = 'christmas-snow';
  snow.setAttribute('aria-hidden', 'true');
  document.body.prepend(snow);
}

function showHolidayPoster() {
  const key = 'holiday_poster_2026_dismissed';
  try {
    if (localStorage.getItem(key) === '1') return;
  } catch (error) {
    console.warn('Could not read holiday poster dismissal:', error);
  }

  const dialog = document.createElement('dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Holiday poster');
  Object.assign(dialog.style, {
    margin: 'auto',
    padding: '0',
    border: '0',
    background: 'transparent',
    overflow: 'visible',
    maxWidth: 'calc(100vw - 32px)',
    maxHeight: 'calc(100vh - 32px)',
  });

  const image = document.createElement('img');
  image.src = new URL('../assets/holiday-padel-2026.png', import.meta.url).href;
  image.alt = 'Happy Holiday! Festive padel match';
  Object.assign(image.style, {
    display: 'block',
    maxWidth: '100%',
    maxHeight: 'calc(100vh - 32px)',
    width: 'auto',
    height: 'auto',
  });

  const close = document.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close holiday poster');
  close.textContent = '×';
  Object.assign(close.style, {
    position: 'absolute',
    top: '8px',
    right: '8px',
    width: '44px',
    height: '44px',
    border: '0',
    borderRadius: '50%',
    background: '#fff',
    color: '#111',
    fontSize: '28px',
    cursor: 'pointer',
  });
  const dismiss = () => {
    try {
      localStorage.setItem(key, '1');
    } catch (error) {
      console.warn('Could not save holiday poster dismissal:', error);
    }
    dialog.close();
    dialog.remove();
  };
  close.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dismiss();
  });
  dialog.append(image, close);
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
}

const desktop = isDesktopPath(location.pathname);
const ui = desktop ? await import('./desktop/ui.js') : await import('./ui.js');
const pageContainer = document.getElementById('page-container');
document.getElementById('app').appendChild(ui.renderNav());
const router = new Router(ui.routes, pageContainer);

// ─── Load administrator names from static JSON ───
async function loadAdministrators() {
  try {
    const list = await fetch(new URL('../data/administrators.json', import.meta.url).href).then(r => r.ok ? r.json() : []);
    if (Array.isArray(list)) Store.setAdministrators(list);
  } catch { /* fall back to empty admin list */ }
}

// ─── Dev config: auto-inject public Supabase config on localhost ───
async function loadDevSecrets() {
  const isDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (!isDev) return;
  try {
    const cfg = await fetch('/api/dev-config').then(r => r.ok ? r.json() : {});
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      Store.setSupabaseConfig({ url: cfg.supabaseUrl, anonKey: cfg.supabaseAnonKey });
      console.log('Supabase public config loaded from local dev config');
    }
  } catch { /* server not running or no secrets file */ }
}

// Load local test data if available (dev server with local-config.json)
async function loadLocalData() {
  // Skip local data loading on deployed version or if Supabase is configured
  const isDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (!isDev || Store.getSupabaseConfig()) return;

  try {
    const status = await fetch('/api/local-data/status').then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    if (!status.available) return;

    // ─── Matches + players: only on first load ───
    if (Store.isMatchesFullyLoaded()) return;
    console.log('Loading local test data…');
    const [matches, players] = await Promise.all([
      fetch('/api/local-data/matches').then(r => r.json()),
      fetch('/api/local-data/players').then(r => r.json()).catch(() => null),
    ]);
    if (matches.length > 0) {
      Store.setMatches(matches);
      Store.setMatchesFullyLoaded(true);
      if (Array.isArray(players)) {
        const names = players.map(p => p.Name).sort();
        Store.setMembers(names);
      }
      console.log(`Loaded ${matches.length} matches from local data`);
    }
  } catch { /* not running on dev server, or no local data */ }
}

// Each route loads only its own data (see js/services/supabase.js routeScope).
// In-memory Cache is empty on every online page refresh, so the first pull runs
// fresh; later visits to a route reuse cached resources. After each successful
// load the Cache is snapshotted so an offline reload can still render.
const loadRoute = createRouteLoader({
  pull: (hash) => pullForRoute(hash),
  render: () => router.resolve(),
  currentHash: () => window.location.hash,
  onLoaded: () => {
    if (Store.getSupabaseSession()?.access_token && Store.getAccessRole()) Cache.persistSnapshot();
  },
  onError: (e) => {
    console.warn('Supabase auto-pull failed:', e);
    showToast(`⚠️ Sync failed: ${e.message}`);
  },
  onLoadingChange: desktop ? setAppLoading : undefined,
});

function setAppLoading(isLoading) {
  document.body.classList.toggle('app-loading', isLoading);
}

async function loadFromBackend() {
  if (!Store.getSupabaseConfig() || !Store.getSupabaseSession()?.access_token || !Store.getAccessRole()) return;
  await loadRoute(window.location.hash);
}

window.addEventListener('hashchange', () => { loadFromBackend(); });

// Data hydrated from the offline snapshot may be stale; refetch on reconnect.
window.addEventListener('online', () => {
  invalidateReadCache();
  loadFromBackend();
});

async function init() {
  captureAuthSessionFromUrl();
  // One-time migration: drop Supabase-owned data that older builds persisted
  // on this device, so it can never shadow the live backend state.
  localStorage.removeItem('mexicano_azure_conn_str');
  Store.purgeNonPersistedKeys();
  // Offline start only: render the last loaded data instead of nothing.
  if (navigator.onLine === false && Store.getSupabaseSession()?.access_token && Store.getAccessRole()) {
    Cache.hydrateSnapshot();
  }

  if (!desktop) Store.applyDeviceType();
  const startupDone = perfStart('startup');

  // Returning users already have config + session + role: start the route's
  // data load immediately instead of waiting for the serial init below.
  const returningUser = !!(Store.getSupabaseConfig()
    && Store.getSupabaseSession()?.access_token
    && Store.getAccessRole());
  const earlyLoad = returningUser ? loadFromBackend() : null;

  await Promise.all([loadAdministrators(), loadDevSecrets()]);

  await showOnboardingDialog();

  showHolidayPoster();

  await loadLocalData();
  (earlyLoad || loadFromBackend()).then(() => startupDone({ earlyLoad: returningUser }))
    .finally(() => { if (desktop) setAppLoading(false); });

  // Back-fill the `user` tag on an already-granted push subscription so targeted
  // sends can reach this device without the user re-enabling push. Fire-and-forget.
  if (!desktop) resyncPushSubscription().catch(() => {});
}

// Reload on shared login/logout and identity changes, not on token rotation.
const deployId = currentDeployId();
window.addEventListener('storage', (e) => {
  const key = authEventKey(e, deployId);
  if (!key) return;
  if (key === 'mexicano_supabase_session' && !e.newValue) {
    Cache.clear();
    pageContainer.replaceChildren();
    location.reload();
  } else if (key !== 'mexicano_supabase_session' && !getOnboardingStep()) {
    location.reload();
  }
});

registerNativeDeepLinkHandler((url) => {
  if (captureAuthSessionFromUrl(url)) location.reload();
}).catch((error) => {
  console.error('Could not initialize Android deep links:', error);
  showToast(`Android sign-in unavailable: ${error.message}`);
});

init();
if (document.readyState === 'complete') router.resolve();

// Register service worker. Auto-reload once when a NEW sw version takes control
// (an update), so opening the app forces the user onto the latest build.
if (supportsServiceWorker()) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !hadController) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { type: 'module', updateViaCache: 'none' }).catch(() => {});
}
