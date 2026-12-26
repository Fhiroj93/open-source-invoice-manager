/** Keeps the database file in IndexedDB. */
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("app", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function use<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, no) => { const t = db.transaction("files", mode, mode === "readwrite" ? { durability: "strict" } : {}), r = f(t.objectStore("files")); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error ?? r.error); }); } finally { db.close(); }
}
export const load = () => use<Uint8Array | undefined>("readonly", (s) => s.get("database"));
export const save = (d: Uint8Array) => use("readwrite", (s) => s.put(d, "database"));
