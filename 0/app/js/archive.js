// ————————————————————————————————————————————————
// archive.js — архив листов.
// Каждый лист архива — отдельный файл userdata_keep/data/drawer/<имя>.json,
// зашифрованный тем же ключом от пароля, что и черновик. Чтение и запись
// идут через мост в оболочку (TetrSiteHost).
//
// Список архива ничего не расшифровывает: оболочка отдаёт только имена,
// размеры и даты файлов. Текст файла читается и расшифровывается одним
// файлом — и только когда лист вставляют в текст.
// ————————————————————————————————————————————————

import { lsGet, lsSet } from "./common.js";

export const archiveReady = () => !!(window.TetrSite && window.TetrSite.IsShell);

// Мост отвечает строкой {ok:…}; любая неудача — исключение с причиной.
function invoke(method, ...args) {
  if (!archiveReady()) throw new Error("архив работает только в приложении");
  const r = JSON.parse(window.TetrSite[method](...args));
  if (!r.ok) throw new Error(r.reason || method);
  return r;
}

export const baseName = name => String(name || "").replace(/\.json$/i, "");
// Имя файла: без папок и символов, запрещённых в имени файла Windows.
const toFileName = title => String(title || "").replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 120) + ".json";

// ————— Список: без расшифровки —————

// [{ name, bytes, mtime }] — mtime в секундах. Сортировка — как в старой
// версии: по имени, по дате или в собственном порядке (перетаскиванием).
export const SORT_KEY = "drawer-sort", ORDER_KEY = "drawer-order";
export async function archiveList(sortMode) {
  const items = (invoke("ListArticles").items || []).map(it => ({ name: it.name, bytes: it.bytes, mtime: it.mtime }));
  const list = items.slice();
  if (sortMode === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  else if (sortMode === "custom") {
    const pos = new Map((await archiveOrder()).map((n, i) => [n.toLowerCase(), i]));
    list.sort((a, b) => {
      const ia = pos.has(a.name.toLowerCase()) ? pos.get(a.name.toLowerCase()) : 1e9;
      const ib = pos.has(b.name.toLowerCase()) ? pos.get(b.name.toLowerCase()) : 1e9;
      return ia !== ib ? ia - ib : (b.mtime || 0) - (a.mtime || 0);
    });
  } else list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  return list;
}

export async function archiveOrder() {
  try {
    const arr = JSON.parse(lsGet(ORDER_KEY) || "null");
    return Array.isArray(arr) ? arr.filter(x => typeof x === "string") : [];
  } catch { return []; }
}
export function saveArchiveOrder(names) {
  lsSet(ORDER_KEY, JSON.stringify(names || []));
}

// ————— Один файл —————

// Снимок листа: { v, saved, json, marks, bookmarks, plan }. Чужой файл — null.
export function archiveRead(name) {
  const d = JSON.parse(invoke("ReadArticle", name).json);
  return d && d.json && d.json.type === "doc" ? d : null;
}

// Записать снимок листа в файл с этим именем (существующий заменяется целиком).
export function archiveWrite(name, snap) {
  return invoke("WriteArticle", toFileName(name), JSON.stringify(snap)).name;
}

export function archiveRename(oldName, newName) {
  return invoke("RenameArticle", oldName, toFileName(newName)).name;
}

export function archiveDelete(name) {
  invoke("DeleteArticle", name);
}

// ————— Слияние двух снимков: второй лист дописывается снизу первого —————

// Размер узла в позициях документа — на него сдвигаются пометки и закладки второго листа.
function nodeSize(n) {
  if (n.type === "text") return (n.text || "").length;
  if (n.type === "hardBreak") return 1;
  if (Array.isArray(n.content)) return n.content.reduce((s, c) => s + nodeSize(c), 0) + 2;
  return 1;
}
export const jsonDocSize = doc => Array.isArray(doc?.content) ? doc.content.reduce((s, c) => s + nodeSize(c), 0) : 0;

// Пометки и закладки хранятся как { v, items }.
export function shiftMarks(data, off) {
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) return { v: 1, items: [] };
  return { v: 1, items: items.map(it => ({ ...it, from: (it.from || 0) + off, to: (it.to || 0) + off })) };
}

// Первый лист остаётся как есть, второй дописывается ему снизу; план — абзацы обоих планов подряд.
export function mergeSnaps(first, second) {
  const off = jsonDocSize(first.json);
  const plans = [first.plan, second.plan].filter(p => p?.content?.length);
  return {
    v: 1,
    saved: new Date().toISOString(),
    json: { type: "doc", content: [...(first.json.content || []), ...(second.json.content || [])] },
    marks: { v: 1, items: [...shiftMarks(first.marks, 0).items, ...shiftMarks(second.marks, off).items] },
    bookmarks: { v: 1, items: [...shiftMarks(first.bookmarks, 0).items, ...shiftMarks(second.bookmarks, off).items] },
    plan: plans.length ? { type: "doc", content: plans.flatMap(p => p.content || []) } : null
  };
}
