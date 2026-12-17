// Deploy identity for parallel GitHub Pages previews (see
// .github/features/preview-deployments.md). Main → id ''; a branch preview served
// at /…/preview/<slug>/ → id '<slug>'. Main keeps all legacy key/cache names.

export function getDeployId(pathname = '') {
  const m = /\/preview\/([a-z0-9-]+)(\/|$)/.exec(pathname);
  return m ? m[1] : '';
}

export function slugifyBranch(branch) {
  return String(branch).toLowerCase().replace(/[^a-z0-9-]/g, '-');
}

export function isDesktopPath(pathname = '') {
  const preview = /\/preview\/[a-z0-9-]+\//.exec(pathname);
  const relativePath = preview ? pathname.slice(preview.index + preview[0].length)
    : pathname.replace(/^\/(?:Mexicano_v3\/)?/, '');
  return /^desktop(?:\/|$)/.test(relativePath);
}

export function pairedUiHome(pathname) {
  const home = pathname.replace(/index\.html$/, '').replace(/\/?$/, '/');
  return isDesktopPath(home) ? home.replace(/desktop\/$/, '') : `${home}desktop/`;
}

export function nsPrefix(id) {
  return id ? `preview-${id}:` : '';
}

export function uiPrefix(id, desktop) {
  return desktop ? `ui-desktop:${nsPrefix(id)}` : nsPrefix(id);
}

function cachePrefix(id, desktop) {
  if (desktop) return `mexicano-ui:desktop${id ? `:${id}` : ''}-v`;
  return id ? `mexicano-${id}-v` : 'mexicano-v';
}

export function getCacheName(version, id, desktop = false) {
  return `${cachePrefix(id, desktop)}${version}`;
}

export function isOwnCache(name, id, desktop = false) {
  const prefix = cachePrefix(id, desktop);
  return name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length));
}

export function currentDeployId() {
  return getDeployId(globalThis.location?.pathname);
}

const SHARED_AUTH_KEYS = new Set([
  'mexicano_supabase_config',
  'mexicano_supabase_session',
  'mexicano_access_role',
  'mexicano_access_expires_at',
  'mexicano_current_player_id',
  'mexicano_current_user',
]);
const SHARED_LOCAL_KEYS = new Set([...SHARED_AUTH_KEYS, 'holiday_poster_2026_dismissed']);

export function authEventKey(event, id) {
  const prefix = nsPrefix(id);
  if (event.storageArea !== localStorage || !event.key?.startsWith(prefix)) return null;
  const key = event.key.slice(prefix.length);
  return SHARED_AUTH_KEYS.has(key) ? key : null;
}

let removeRawLocalItem;

export function removeFromBothUis(key) {
  const id = currentDeployId();
  const remove = removeRawLocalItem ?? localStorage.removeItem.bind(localStorage);
  for (const desktop of [false, true]) {
    remove(uiPrefix(id, desktop) + key);
  }
}

// Patch Storage.prototype so localStorage/sessionStorage keys are transparently
// prefixed. Instance-level overrides are impossible (Storage named-property
// setter would store them as items), hence the prototype patch.
export function installStorageNamespace(proto, id, { desktop = false, local } = {}) {
  const prefix = uiPrefix(id, desktop);
  if (!prefix) return () => {};
  const authPrefix = nsPrefix(id);
  const scopedKey = (store, key) =>
    (desktop && store === local && SHARED_LOCAL_KEYS.has(key) ? authPrefix : prefix) + key;
  const orig = {
    getItem: proto.getItem,
    setItem: proto.setItem,
    removeItem: proto.removeItem,
    key: proto.key,
    clear: proto.clear,
    length: Object.getOwnPropertyDescriptor(proto, 'length'),
  };
  if (local) removeRawLocalItem = orig.removeItem.bind(local);
  const ownKeys = (store) => {
    const out = [];
    const n = orig.length.get.call(store);
    for (let i = 0; i < n; i++) {
      const k = orig.key.call(store, i);
      if (k && k.startsWith(prefix)) out.push(k);
    }
    return out;
  };
  proto.getItem = function (k) { return orig.getItem.call(this, scopedKey(this, k)); };
  proto.setItem = function (k, v) { return orig.setItem.call(this, scopedKey(this, k), v); };
  proto.removeItem = function (k) { return orig.removeItem.call(this, scopedKey(this, k)); };
  proto.key = function (i) {
    const k = ownKeys(this)[i];
    return k === undefined ? null : k.slice(prefix.length);
  };
  proto.clear = function () { ownKeys(this).forEach(k => orig.removeItem.call(this, k)); };
  Object.defineProperty(proto, 'length', {
    configurable: true,
    enumerable: orig.length.enumerable,
    get() { return ownKeys(this).length; },
  });
  return () => {
    if (local) removeRawLocalItem = undefined;
    proto.getItem = orig.getItem;
    proto.setItem = orig.setItem;
    proto.removeItem = orig.removeItem;
    proto.key = orig.key;
    proto.clear = orig.clear;
    Object.defineProperty(proto, 'length', orig.length);
  };
}
