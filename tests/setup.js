const storageValues = new WeakMap();

Object.defineProperties(Storage.prototype, {
  length: {
    configurable: true,
    get() {
      return storageValues.get(this)?.size ?? 0;
    },
  },
  clear: {
    configurable: true,
    value() {
      storageValues.get(this)?.clear();
    },
  },
  getItem: {
    configurable: true,
    value(key) {
      const values = storageValues.get(this);
      return values?.has(String(key)) ? values.get(String(key)) : null;
    },
  },
  key: {
    configurable: true,
    value(index) {
      return [...(storageValues.get(this)?.keys() ?? [])][index] ?? null;
    },
  },
  removeItem: {
    configurable: true,
    value(key) {
      storageValues.get(this)?.delete(String(key));
    },
  },
  setItem: {
    configurable: true,
    value(key, value) {
      storageValues.get(this)?.set(String(key), String(value));
    },
  },
});

function createStorage() {
  const storage = Object.create(Storage.prototype);
  storageValues.set(storage, new Map());
  return storage;
}

for (const key of ['localStorage', 'sessionStorage']) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: createStorage(),
  });
}
