

import { IdbKV } from "./idb.js";
import { toast, warnOnce } from "./common.js";

let quotaWarned = 0;

function quotaMessage(context) {
  const now = Date.now();
  if (now - quotaWarned < 5e3) return;
  quotaWarned = now;
  toast("Хранилище переполнено — последние изменения " + context + " могут не сохраниться", 5e3);
}

function isQuotaError(err) {
  return err && (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED" || /quota/i.test(String(err.message || "")));
}

// Сохранение сорвалось не из-за квоты: в журнал и на экран — молча
// терять правки нельзя.
let failWarned = 0;
function failMessage(key, err) {
  console.warn("[t] не сохранилось (" + key + "):", err);
  const now = Date.now();
  if (now - failWarned < 5e3) return;
  failWarned = now;
  toast("Не удалось сохранить — изменения могут пропасть. Проверьте свободное место на диске", 6e3);
}

// Чтение с различением «записи нет» и «запись не читается» (другой ключ,
// повреждение): во втором случае перезаписывать её нельзя.
export async function kvLoad(key) {
  try {
    const v = await IdbKV.get(key);
    if (v !== undefined && v !== null) return { value: v, unreadable: false };
  } catch (err) {
    warnOnce("idb-read:" + key, "IndexedDB не читается (" + key + "):", err);
    return { value: null, unreadable: true };
  }
  return { value: null, unreadable: false };
}

// Запись, которая не читается, сохраняется как резервная копия — и только
// после этого рабочий ключ можно перезаписывать.
export async function keepUnreadable(key, what) {
  let ok = false;
  try {
    ok = await IdbKV.backup(key, key + ".lost-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"));
  } catch (err) {
    warnOnce("idb-backup:" + key, "Резервная копия не создана:", err);
  }
  toast(ok ? what + " не читается — прежняя запись сохранена как резервная копия"
           : what + " не читается, и резервная копия не создана", 8e3);
  return ok;
}

export async function kvSet(key, value, context) {
  try {
    await IdbKV.put(key, value);
    return true;
  } catch (err) {
    if (isQuotaError(err)) quotaMessage(context || "не сохранились"); else failMessage(key, err);
    throw err;
  }
}

let persistRequested = false;

export async function ensurePersistentStorage() {
  try {
    if (!navigator.storage) return false;
    if (navigator.storage.persisted && await navigator.storage.persisted()) return true;
    if (!navigator.storage.persist) return false;
    if (!persistRequested) {

      persistRequested = true;
      await navigator.storage.persist();
    }
    return !!(navigator.storage.persisted && await navigator.storage.persisted());
  } catch (err) {
    warnOnce("storage-persist", "Не удалось запросить постоянное хранилище:", err);
    return false;
  }
}

