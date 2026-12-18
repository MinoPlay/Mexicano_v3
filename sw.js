// Single source of truth for the app version / cache name.
// Bump APP_VERSION by +1 each release. js/version.js imports it.
import { networkFirst, shouldHandleRequest } from './js/sw-fetch.js';
import { addNotification } from './js/services/notification-store.js';
import { currentDeployId, getCacheName, isDesktopPath, isOwnCache } from './js/deploy-env.js';

export const APP_VERSION = 171;

const DEPLOY_ID = currentDeployId();
const DESKTOP = isDesktopPath(globalThis.location?.pathname);
const CACHE_NAME = getCacheName(APP_VERSION, DEPLOY_ID, DESKTOP);
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  ...(DESKTOP ? ['./css/desktop.css'] : []),
];
const SHARED_ASSETS = [
  './sw.js',
  './data/administrators.json',
  './data/supabase-config.json',
  './assets/favicon.ico',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './css/variables.css',
  './css/base.css',
  './css/components.css',
  './css/pages.css',
  './js/app.js',
  './js/cache.js',
  './js/router.js',
  './js/version.js',
  './js/store.js',
  './js/state.js',
  './js/services/tournament.js',
  './js/services/elo.js',
  './js/services/statistics.js',
  './js/services/backend.js',
  './js/services/http.js',
  './js/services/local.js',
  './js/services/pat-url.js',
  './js/services/perf.js',
  './js/services/ranking.js',
  './js/services/attendance.js',
  './js/services/doodle.js',
  './js/services/members.js',
  './js/services/push.js',
  './js/services/notification-store.js',
  './js/services/pinned-announcements.js',
  './js/services/round-log.js',
  './js/services/route-loader.js',
  './js/services/supabase.js',
  './js/services/telegram.js',
  './js/services/tournament-shape.js',
  './js/sw-fetch.js',
  './js/deploy-env.js',
  './js/storage-ns-init.js',
  './js/components/nav.js',
  './js/components/match-card.js',
  './js/components/score-input.js',
  './js/components/player-profile.js',
  './js/components/leaderboard.js',
  './js/components/chart.js',
  './js/components/doodle-cell-menu.js',
  './js/components/error-dialog.js',
  './js/components/install-prompt.js',
  './js/components/manual-attendance-dialog.js',
  './js/components/notification-bell.js',
  './js/components/onboarding-dialog.js',
  './js/components/refresh-dialog.js',
  './js/components/sit-out-volunteers.js',
  './js/components/toast.js',
  './js/pages/git-logs.js',
  ...(DESKTOP ? [
    './js/services/player-insights.js',
    ...[
      'ui', 'components/chart', 'components/data-grid', 'components/nav', 'components/pair-heatmap',
      'pages/home', 'pages/tournaments', 'pages/tournament', 'pages/create-tournament', 'pages/statistics',
      'pages/elo-charts', 'pages/attendance', 'pages/doodle', 'pages/settings', 'pages/players', 'pages/player-compare',
    ].map(module => `./js/desktop/${module}.js`),
  ] : [
    './js/ui.js',
    ...[
      'home', 'tournaments', 'tournament', 'create-tournament', 'statistics',
      'elo-charts', 'attendance', 'doodle', 'settings',
    ].map(page => `./js/pages/${page}.js`),
  ]),
];

const isServiceWorker = typeof ServiceWorkerGlobalScope !== 'undefined'
  && self instanceof ServiceWorkerGlobalScope;

if (isServiceWorker) {
  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches.open(CACHE_NAME)
        .then(cache => cache.addAll([
          ...SHELL_ASSETS.map(asset => new URL(asset, self.registration.scope).href),
          ...SHARED_ASSETS.map(asset => new URL(asset, import.meta.url).href),
        ]))
        .then(() => self.skipWaiting())
    );
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys()
        .then(keys => Promise.all(
          keys.filter(k => k !== CACHE_NAME && isOwnCache(k, DEPLOY_ID, DESKTOP)).map(k => caches.delete(k))
        ))
        .then(() => self.clients.claim())
    );
  });

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    // Only same-origin GETs use the cache strategy. Cross-origin requests
    // (GitHub API, Telegram, push) bypass the SW so their AbortController
    // timeouts work and auth'd responses are never cached — otherwise an
    // installed mobile PWA hangs on completion (End Tournament → finalize).
    if (!shouldHandleRequest(req, self.location.origin, self.location.pathname)) return;
    // Network-first with HTTP-cache bypass (see js/sw-fetch.js): always pull the
    // latest files so updates reach every device; cache is offline fallback only.
    event.respondWith(networkFirst(req, {
      fetch, caches, cacheName: CACHE_NAME,
      offlineFallback: new URL('index.html', self.registration.scope).href,
    }));
  });
}

if (isServiceWorker && !DESKTOP) {
  const isCurrentUi = (client) => shouldHandleRequest(
    { method: 'GET', url: client.url }, self.location.origin, self.location.pathname,
  );
  self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
    const title = data.title || 'Mexicano';
    const options = {
      body: data.body || '',
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png',
      data: { url: data.url || './' },
    };
    // Keep the native OS popup, and also save to history so the in-app bell
    // shows past notifications even after they've disappeared from the tray.
    event.waitUntil(Promise.all([
      self.registration.showNotification(title, options),
      addNotification({ title, body: options.body, url: options.data.url }).then(() =>
        self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      ).then(clientList => {
        clientList.filter(isCurrentUi).forEach(client => client.postMessage({ type: 'mexicano-notification-added' }));
      }).catch(() => { /* history is best-effort; native popup already fired */ }),
    ]));
  });

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = event.notification.data?.url || './';
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        for (const client of clientList.filter(isCurrentUi)) {
          if ('focus' in client) return client.focus();
        }
        return self.clients.openWindow(target);
      })
    );
  });
}
