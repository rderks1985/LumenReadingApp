// Tiny promise wrapper around IndexedDB (local mode storage).
const DB_NAME = "lumen";
const VERSION = 4;
const STORES = {
  books: "id",
  files: "id",          // { id, blob }
  book_text: "key",     // { key: `${book_id}:${spine_index}`, book_id, ... }
  reading_progress: "book_id",
  bookmarks: "id",
  finished_books: "id",
  reading_sessions: "id",
  goals: "key",         // `${period}:${metric}:${year}` (year 0 = any year)
  vocab: "id",
  tbr_items: "id",      // to-read list entries
  portraits: "id",      // AI character portraits (image kept as a data URL)
  ai_answers: "id",     // saved AI answers
};

let dbp;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        for (const [name, keyPath] of Object.entries(STORES)) {
          if (!d.objectStoreNames.contains(name)) {
            const s = d.createObjectStore(name, { keyPath });
            if (name === "book_text") s.createIndex("book_id", "book_id");
          }
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function get(store, key) {
  const d = await db();
  return wrap(d.transaction(store).objectStore(store).get(key));
}
export async function all(store) {
  const d = await db();
  return wrap(d.transaction(store).objectStore(store).getAll());
}
export async function byIndex(store, index, value) {
  const d = await db();
  return wrap(d.transaction(store).objectStore(store).index(index).getAll(value));
}
export async function put(store, value) {
  const d = await db();
  const tx = d.transaction(store, "readwrite");
  tx.objectStore(store).put(value);
  return new Promise((res, rej) => { tx.oncomplete = () => res(value); tx.onerror = () => rej(tx.error); });
}
export async function putMany(store, values) {
  const d = await db();
  const tx = d.transaction(store, "readwrite");
  const s = tx.objectStore(store);
  values.forEach((v) => s.put(v));
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
export async function del(store, key) {
  const d = await db();
  const tx = d.transaction(store, "readwrite");
  tx.objectStore(store).delete(key);
  return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
