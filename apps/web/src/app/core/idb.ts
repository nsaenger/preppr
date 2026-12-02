// Minimal promise wrapper over IndexedDB. `meta` holds what must be readable before unlock
// (wrapped key, server choice); everything in `records` is AES-GCM ciphertext.
export type Store = 'meta' | 'records';

let db: Promise<IDBDatabase> | undefined;

function openDb() {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('preppr', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('meta');
      req.result.createObjectStore('records');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

async function run<T>(store: Store, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await openDb()).transaction(store, mode);
  const req = op(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** All [key, value] pairs whose key starts with `prefix`, in key order. */
async function byPrefix<T>(store: Store, prefix: string): Promise<[string, T][]> {
  const tx = (await openDb()).transaction(store, 'readonly');
  const range = IDBKeyRange.bound(prefix, prefix + '￿');
  const keys = tx.objectStore(store).getAllKeys(range);
  const values = tx.objectStore(store).getAll(range);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(keys.result.map((k, i) => [String(k), values.result[i] as T]));
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const idb = {
  byPrefix,
  get: <T>(store: Store, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key)),
  put: (store: Store, key: string, value: unknown) => run(store, 'readwrite', (s) => s.put(value, key)),
  delete: (store: Store, key: string) => run(store, 'readwrite', (s) => s.delete(key)),
};
