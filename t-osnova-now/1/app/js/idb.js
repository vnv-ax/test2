

const DB_NAME = "cabinet-cache";
const STORE = "kv";

const CHUNK_LIMIT_DEFAULT = 100 * 1024 * 1024;
const CHUNK_SUFFIX = "#c";

// — Шифрование значений паролем (AES-GCM). Ключ приходит с замка-экрана.
// Бинарные значения (кэш моделей) и файловые хэндлы автосохранения не шифруются.
let cryptoKey = null;      // CryptoKey AES-GCM или null
let cryptoReady = false;   // false → операции ждут окончания ввода пароля
const cryptoQueue = [];

export async function setIdbCrypto(hexOrNull) {
  if (!hexOrNull) {
    cryptoKey = null;
    cryptoReady = true; // без обёртки (браузер без приложения) — открытый режим
    flushQueue();
    return;
  }
  if (typeof hexOrNull !== "string" || !/^[0-9a-fA-F]{64}$/.test(hexOrNull)) {
    throw new Error("Некорректный ключ шифрования IndexedDB");
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hexOrNull.substr(i * 2, 2), 16);
  // При ошибке не переходим в открытый режим: это молча рассекретило бы новые записи.
  cryptoKey = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  cryptoReady = true;
  flushQueue();
}

function flushQueue() {
  while (cryptoQueue.length) cryptoQueue.shift()();
}

function withCrypto(run) {
  if (cryptoReady) return run();
  return new Promise((resolve, reject) => cryptoQueue.push(() => {
    Promise.resolve().then(run).then(resolve, reject);
  }));
}

// Конвертация порциями: String.fromCharCode(...байты) на большой записи
// падает с RangeError (предел числа аргументов), и черновик не сохранялся.
const B64_CHUNK = 32768;
const b64 = bytes => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += B64_CHUNK) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + B64_CHUNK));
  return btoa(binary);
};
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

const isEnc = v => v && typeof v === "object" && !ArrayBuffer.isView(v) && v.enc === "t1" && typeof v.iv === "string" && typeof v.d === "string";

const isHandle = v => v && typeof v === "object" && (v.kind === "file" || v.kind === "directory") && typeof v.name === "string";

async function encryptValue(value) {
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value;
  if (isHandle(value)) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const d = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, data));
  return { enc: "t1", iv: b64(iv), d: b64(d) };
}

async function decryptValue(raw) {
  if (!isEnc(raw)) return raw;
  const iv = unb64(raw.iv);
  const d = unb64(raw.d);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, cryptoKey, d);
  return JSON.parse(new TextDecoder().decode(plain));
}

function chunkLimit() {
  const override = Number(globalThis.__IDB_CHUNK_LIMIT__);
  return Number.isFinite(override) && override > 0 ? override : CHUNK_LIMIT_DEFAULT;
}

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error("IndexedDB: не удалось открыть"));
      };
    });
  }
  return dbPromise;
}

const chunkKey = (key, i) => key + CHUNK_SUFFIX + i;

const isBinary = v => v instanceof ArrayBuffer || ArrayBuffer.isView(v);

function toBytes(v) {
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
}

const isChunkMeta = v => v && typeof v === "object" && !(v instanceof ArrayBuffer) && !ArrayBuffer.isView(v) && v.v === 2 && Number.isInteger(v.chunks) && v.chunks > 0;

function rawGet(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const rq = tx.objectStore(STORE).get(key);
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
}

async function get(key) {
  return withCrypto(async () => {
    const db = await openDb();
    const raw = await rawGet(db, key);
    if (isChunkMeta(raw)) {
      const parts = [];
      let total = 0;
      for (let i = 0; i < raw.chunks; i++) {
        const part = await rawGet(db, chunkKey(key, i));
        if (!isBinary(part)) throw new Error("IndexedDB: фрагмент " + i + " записи не найден — кэш повреждён");
        const bytes = toBytes(part);
        parts.push(bytes);
        total += bytes.length;
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const bytes of parts) {
        out.set(bytes, off);
        off += bytes.length;
      }
      return out.buffer;
    }
    return await decryptValue(raw);
  });
}

async function put(key, value) {
  return withCrypto(async () => {
    const db = await openDb();
    const stored = cryptoKey && !isBinary(value) && !isHandle(value) ? await encryptValue(value) : value;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      // Сначала удаляем все старые фрагменты, включая хвост при уменьшении
      // значения. Всё происходит в той же транзакции, что и новая запись.
      const prefix = key + CHUNK_SUFFIX;
      const cursorReq = store.openKeyCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); return; }
        if (isBinary(stored) && stored.byteLength > chunkLimit()) {
          const bytes = toBytes(stored);
          const limit = chunkLimit();
          const n = Math.ceil(bytes.length / limit);
          for (let i = 0; i < n; i++) store.put(bytes.slice(i * limit, (i + 1) * limit), chunkKey(key, i));
          store.put({ v: 2, chunks: n, size: bytes.length }, key);
        } else store.put(stored, key);
      };
      cursorReq.onerror = () => reject(cursorReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB: транзакция прервана"));
    });
  });
}

async function del(key) {
  return withCrypto(async () => {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      store.delete(key);
      const prefix = key + CHUNK_SUFFIX;
      const cursorReq = store.openKeyCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) { store.delete(cursor.primaryKey); cursor.continue(); }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB: транзакция прервана"));
    });
  });
}

async function keys() {
  return withCrypto(async () => {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const rq = tx.objectStore(STORE).getAllKeys();
      rq.onsuccess = () => resolve(rq.result || []);
      rq.onerror = () => reject(rq.error);
    });
  });
}

// Размер записи в байтах — без чтения содержимого и без расшифровки:
// по нему решается, нужен ли второй экран загрузки. Текст лежит шифром
// ({enc, iv, d}) — размер даёт длина base64-строки d, умноженная на 3/4.
export async function rawSize(key) {
  try {
    const db = await openDb();
    const raw = await rawGet(db, key);
    if (raw == null) return 0;
    if (isChunkMeta(raw)) {
      let total = 0;
      for (let i = 0; i < raw.chunks; i++) {
        const part = await rawGet(db, chunkKey(key, i));
        if (part == null) continue;
        total += measureRaw(part);
      }
      return total;
    }
    return measureRaw(raw);
  } catch { return 0; }
}

function measureRaw(raw) {
  if (raw == null) return 0;
  if (isEnc(raw)) return Math.round(String(raw.d || "").length * 3 / 4);
  if (raw.byteLength != null) return raw.byteLength;
  if (raw.size != null) return raw.size;
  if (typeof raw === "string") return raw.length;
  if (typeof raw === "object") { try { return JSON.stringify(raw).length; } catch { return 0; } }
  return 0;
}

// Есть ли запись. Кэши моделей проверяются так: читать из хранилища
// двухсотмегабайтный буфер только чтобы узнать, что он существует, дорого.
async function has(key) {
  return withCrypto(async () => {
    const db = await openDb();
    return await rawGet(db, key) !== undefined;
  });
}

// Запись как есть, без расшифровки: обёртка и её фрагменты.
async function readRaw(db, key) {
  const meta = await rawGet(db, key);
  if (!isChunkMeta(meta)) return { meta, parts: null };
  const parts = [];
  for (let i = 0; i < meta.chunks; i++) parts.push(await rawGet(db, chunkKey(key, i)));
  return { meta, parts };
}

// Резервная копия записи под другим именем — для той, что не читается:
// перезапись рабочего ключа её не затронет.
async function backup(from, to) {
  return withCrypto(async () => {
    const db = await openDb();
    const { meta, parts } = await readRaw(db, from);
    if (meta === undefined) return false;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      store.put(meta, to);
      if (parts) parts.forEach((part, i) => store.put(part, chunkKey(to, i)));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB: транзакция прервана"));
    });
    return true;
  });
}

export const IdbKV = {
  get: get,
  put: put,
  del: del,
  keys: keys,
  has: has,
  backup: backup
};
