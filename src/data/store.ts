// Storage that scales with the disk.
//
// Adapted from the Interactive History Map's store.ts, for the same reason it
// exists there: the documents here outgrow localStorage. The Wookieepedia cache
// holds an intro paragraph per visited world and the edit layer holds a record
// per corrected planet — localStorage would stringify all of it synchronously on
// every save, on the way to a cap it eventually hits anyway.
//
// ponytail: a few keys, read once at boot, written whole. No query language, no
// indexes, no Dexie. Upgrade path is an object store per document if a single
// write ever gets slow enough to notice — measure `set()` before adding one.

// Suffixed because the stored plate alignment changed shape when the plate
// stopped being square (one `size` became `sizeX`/`sizeZ`); a saved v1 nudge
// would have scaled the artwork to NaN.
const DB = 'sw-galaxy-map-2'
const KV = 'kv'

let dbp: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  return (dbp ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(KV)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
    // open() can hang rather than fail: a deleteDatabase left pending by another
    // tab blocks it indefinitely and fires neither success nor error. The map
    // boots through the edit layer, so without this the whole app waits on
    // storage forever instead of opening without its amendments.
    r.onblocked = () => rej(new Error('indexeddb blocked'))
    setTimeout(() => rej(new Error('indexeddb timed out')), 4000)
    // A rejected promise cached here would fail every later write too, so the
    // next call gets a fresh attempt.
  }).catch((e) => {
    dbp = null
    throw e
  }))
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (d) =>
      new Promise<T>((res, rej) => {
        const t = d.transaction(KV, mode)
        const req = fn(t.objectStore(KV))
        req.onsuccess = () => res(req.result as T)
        // Both are needed: the request can succeed and the transaction still
        // abort on quota, which is exactly the case this file exists for.
        t.onerror = () => rej(t.error)
        t.onabort = () => rej(t.error)
      }),
  )
}

export const get = <T>(key: string): Promise<T | undefined> =>
  run<T | undefined>('readonly', (s) => s.get(key))

export const set = (key: string, value: unknown): Promise<void> =>
  run<void>('readwrite', (s) => s.put(value, key))

/**
 * Read a document, returning undefined on any failure rather than throwing.
 * A browser with IndexedDB blocked (private mode, hardened settings) must still
 * open the map — it just will not remember anything.
 */
export async function load<T>(key: string, parse: (raw: unknown) => T): Promise<T | undefined> {
  try {
    const v = await get<unknown>(key)
    if (v !== undefined) return parse(v)
  } catch (e) {
    console.warn('could not read', key, e)
  }
  return undefined
}

export const drop = (key: string): Promise<void> => run<void>('readwrite', (s) => s.delete(key))
