// ————————————————————————————————————————————————
// drawer.js — «Файлы»: шторка архива, выезжающая снизу.
// Как в старой версии: архив — это ящик с именованными текстами.
//   • Записать (кнопка или Ctrl+S) — диалог: имя, список имеющихся,
//     «Заменить целиком» или «Добавить снизу» к существующему.
//   • Открыть — вставить текст из ящика в лист: с заменой или в продолжение.
//     Файл остаётся в ящике.
//   • Правый клик — переименовать, удалить. Сортировка: имя, дата, свой порядок.
//   • Лист, записанный под именем, при выходе молча перезаписывается в свой файл.
// Архив — файлы drawer/*.json, зашифрованные ключом от пароля (archive.js).
// Список не расшифровывает ничего: файл читается только при вставке.
// ————————————————————————————————————————————————

import { toast, warnOnce, lsGet, lsSet } from "./common.js";
import { HandMarks } from "./handmarks.js";
import { Bookmarks } from "./bookmarks.js";
import { getEditorJson, getEditorText, setEditorJson, flushDraft } from "./app.js";
import { planJson, setPlanJson } from "./panel.js";
import {
  archiveReady, baseName, archiveList, archiveOrder, saveArchiveOrder, archiveRead,
  archiveWrite, archiveRename, archiveDelete, mergeSnaps, shiftMarks, jsonDocSize, SORT_KEY
} from "./archive.js";

const SORTS = ["name", "date", "custom"];
const $ = id => document.getElementById(id);
const esc = v => String(v).replace(/[&"]/g, c => (c === "&" ? "&amp;" : "&quot;"));
const kb = bytes => bytes < 1024 ? bytes + " Б" : Math.round(bytes / 1024) + " КБ";
const fmtDate = ts => {
  const d = new Date(ts * 1000);
  if (isNaN(d)) return "";
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

let veil = null;          // открытая шторка
let sortMode = SORTS.includes(lsGet(SORT_KEY)) ? lsGet(SORT_KEY) : "date";
let currentName = null;   // лист открыт из ящика под этим именем — при выходе перезаписывается

// Снимок листа: текст с акцентами, закладками и планом.
const snapshot = () => ({
  v: 1,
  saved: new Date().toISOString(),
  json: getEditorJson(),
  marks: HandMarks.serialize(),
  bookmarks: Bookmarks.serialize(),
  plan: planJson()
});
const firstLine = json => {
  const walk = n => n ? (n.type === "text" ? n.text : (n.content || []).map(walk).join("")) : "";
  for (const n of json?.content || []) {
    const t = walk(n).trim();
    if (t) return t.slice(0, 60);
  }
  return "";
};

import { openModal as modal } from "./modal.js";
import { snapNow } from "./snapshots.js";

// ————— Диалоги —————

// Удаление необратимо, поэтому лист убирается из ящика только после «Так точно».
function confirmDelete(name) {
  return new Promise(resolve => {
    const { v, close } = modal(`
      <h3 class="modal-title">Удаление безвозвратно</h3>
      <p class="modal-note"></p>
      <div class="modal-actions">
        <button type="button" class="tray-btn" data-no>Отложить</button>
        <button type="button" class="tray-btn primary" data-yes>Так точно</button>
      </div>`);
    v.querySelector(".modal-note").textContent = `«${baseName(name)}» нельзя будет вернуть.`;
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
    let finished = false;
    const done = yes => {
      if (finished) return;
      finished = true;
      document.removeEventListener("keydown", onKey, true);
      close();
      resolve(yes);
    };
    document.addEventListener("keydown", onKey, true);
    v.addEventListener("click", e => {
      if (e.target.closest("[data-yes]")) done(true);
      else if (e.target.closest("[data-no]")) done(false);
    });
    v.querySelector("[data-no]").focus();
  });
}

function renameDialog(name) {
  const { v, close } = modal(`
    <h3 class="modal-title">Переименовать</h3>
    <input class="modal-input" type="text" spellcheck="false">
    <div class="modal-actions">
      <button type="button" class="tray-btn" data-no>Отмена</button>
      <button type="button" class="tray-btn primary" data-go>Переименовать</button>
    </div>`);
  const inp = v.querySelector("input");
  inp.value = baseName(name);
  const go = () => {
    const title = inp.value.trim();
    if (!title) return toast("Имя пустое");
    if (title + ".json" === name) return close();
    try {
      const newName = archiveRename(name, title);
      if (currentName === name) currentName = newName;
      toast("Переименовано: " + baseName(newName));
      close();
      refresh();
    } catch (err) { toast("Не удалось переименовать: " + (err?.message || err)); }
  };
  v.querySelector("[data-go]").addEventListener("click", go);
  v.querySelector("[data-no]").addEventListener("click", close);
  inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  inp.focus();
  inp.select();
}

// «Записать» — диалог каждой записи: имя, список файлов, заменить целиком
// (новое имя = создать файл) или добавить снизу к существующему.
export async function openSaveDialog() {
  if (!archiveReady()) return toast("Архив работает только в приложении");
  if (!getEditorText().trim()) return toast("Текст пуст — нечего записывать");
  const snap = snapshot();
  const names = (await archiveList("name")).map(it => it.name);
  const suggested = currentName ? baseName(currentName) : firstLine(snap.json);
  const { v, close } = modal(`
    <h3 class="modal-title">Записать в архив</h3>
    <input class="modal-input" type="text" placeholder="Имя текста…" spellcheck="false">
    ${names.length ? `<div class="modal-list">${names.map(n => `<button type="button" class="modal-pick" data-name="${esc(n)}">${esc(baseName(n))}</button>`).join("")}</div>` : ""}
    <p class="modal-note">Новое имя — создастся файл; существующее — заменится целиком или допишется снизу.</p>
    <div class="modal-actions">
      <button type="button" class="tray-btn" data-no>Отмена</button>
      <button type="button" class="tray-btn" data-append ${names.length ? "" : "disabled"}>Добавить снизу</button>
      <button type="button" class="tray-btn primary" data-go>Записать</button>
    </div>`);
  const inp = v.querySelector("input");
  inp.value = suggested;
  v.querySelectorAll(".modal-pick").forEach(b => b.addEventListener("click", () => { inp.value = baseName(b.dataset.name); inp.focus(); }));
  v.querySelector("[data-no]").addEventListener("click", close);
  v.querySelector("[data-go]").addEventListener("click", () => {
    if (!inp.value.trim()) return toast("Укажите имя");
    try {
      currentName = archiveWrite(inp.value, snap);
      toast("Записано: " + baseName(currentName));
      close();
      refresh();
    } catch (err) { toast("Не удалось записать: " + (err?.message || err)); }
  });
  v.querySelector("[data-append]").addEventListener("click", () => {
    if (!inp.value.trim()) return toast("Укажите имя");
    const name = inp.value.trim() + ".json";
    const known = names.find(n => n.toLowerCase() === name.toLowerCase());
    if (!known) return toast("Такого файла нет — дописывать можно только в существующий");
    try {
      const art = archiveRead(known);
      if (!art) return toast("Файл не похож на лист приложения");
      currentName = archiveWrite(known, mergeSnaps(art, snap));
      toast("Добавлено снизу в: " + baseName(currentName));
      close();
      refresh();
    } catch (err) { toast("Не удалось записать: " + (err?.message || err)); }
  });
  inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); v.querySelector("[data-go]").click(); } });
  inp.focus();
  inp.select();
}

// При выходе лист, взятый из ящика, молча перезаписывается в свой файл.
export function saveArchiveQuiet() {
  if (!currentName || !archiveReady()) return;
  try { archiveWrite(currentName, snapshot()); }
  catch (err) { warnOnce("doc-save-exit", "Лист не перезаписался в архив:", err); }
}

// ————— Вставка из ящика —————

// С заменой: лист становится текстом файла. currentName не запоминается:
// файл остаётся в ящике в своём виде.
async function applyReplace(art) {
  await snapNow("перед вставкой из архива с заменой");
  setEditorJson(art.json);
  HandMarks.restore(art.marks || null);
  Bookmarks.restore(art.bookmarks || null);
  setPlanJson(art.plan || null);
  currentName = null;
  toast("Текст вставлен с заменой");
}

// В продолжение: текст файла дописывается снизу; пометки и закладки обеих
// частей живы (в старой версии пометки текущего листа при этом терялись).
async function applyContinue(art) {
  await snapNow("перед вставкой из архива в продолжение");
  const cur = getEditorJson(), off = jsonDocSize(cur);
  const curMarks = HandMarks.serialize(), curBookmarks = Bookmarks.serialize(), curPlan = planJson();
  setEditorJson({ type: "doc", content: [...(cur.content || []), ...(art.json.content || [])] });
  HandMarks.restore({ v: 1, items: [...shiftMarks(curMarks, 0).items, ...shiftMarks(art.marks, off).items] });
  Bookmarks.restore({ v: 1, items: [...shiftMarks(curBookmarks, 0).items, ...shiftMarks(art.bookmarks, off).items] });
  const plans = [curPlan, art.plan].filter(q => q?.content?.length);
  if (plans.length) await setPlanJson({ type: "doc", content: plans.flatMap(q => q.content || []) });
  currentName = null;
  toast("Текст добавлен в продолжение");
}

// Открыть из ящика: пустой лист — сразу с заменой; занятый — спросить, как вставить.
async function insertDoc(name) {
  if (!archiveReady()) return;
  let art;
  try { art = archiveRead(name); }
  catch (err) { return toast("Не удалось открыть: " + (err?.message || err)); }
  if (!art) return toast("Файл не похож на лист приложения");
  if (!getEditorText().trim()) { closeDrawer(); applyReplace(art); return; }
  const { v, close } = modal(`
    <h3 class="modal-title">Вставить из архива</h3>
    <p class="modal-note"></p>
    <div class="modal-actions">
      <button type="button" class="tray-btn" data-no>Отмена</button>
      <button type="button" class="tray-btn" data-append>В продолжение</button>
      <button type="button" class="tray-btn primary" data-go>С заменой</button>
    </div>`);
    v.querySelector(".modal-note").textContent = `На листе уже есть текст. Вставить «${baseName(name)}» с заменой или в продолжение?`;
  v.querySelector("[data-no]").addEventListener("click", close);
  const run = async apply => { close(); closeDrawer(); await flushDraft(); apply(art); };
  v.querySelector("[data-go]").addEventListener("click", () => run(applyReplace));
  v.querySelector("[data-append]").addEventListener("click", () => run(applyContinue));
}

// Правый клик по листу в ящике: переименовать или удалить.
let rowPop = null;
function closeRowPop() {
  if (!rowPop) return;
  rowPop.remove();
  rowPop = null;
  document.removeEventListener("pointerdown", rowPopOutside, true);
}
function rowPopOutside(e) {
  if (rowPop && !rowPop.contains(e.target)) closeRowPop();
}
function openRowPop(x, y, name) {
  closeRowPop();
  rowPop = document.createElement("div");
  rowPop.className = "row-pop glass";
  rowPop.innerHTML = `<button type="button" data-rename>Переименовать</button><button type="button" data-delete>Удалить</button>`;
  document.body.appendChild(rowPop);
  rowPop.style.left = Math.min(Math.max(4, x), window.innerWidth - rowPop.offsetWidth - 4) + "px";
  rowPop.style.top = Math.min(Math.max(4, y), window.innerHeight - rowPop.offsetHeight - 4) + "px";
  rowPop.addEventListener("click", e => {
    closeRowPop();
    if (e.target.closest("[data-rename]")) renameDialog(name);
    else if (e.target.closest("[data-delete]")) deleteDoc(name);
  });
  document.addEventListener("pointerdown", rowPopOutside, true);
}

async function deleteDoc(name) {
  if (!(await confirmDelete(name))) return;
  try {
    archiveDelete(name);
    if (currentName === name) currentName = null;
    toast("Удалено: " + baseName(name));
  } catch (err) {
    warnOnce("doc-del", "Файл не удалился:", err);
    toast("Не удалось удалить: " + (err?.message || err));
  }
  refresh();
}

// ————— Шторка —————

let refresh = () => {};

export async function openDrawer() {
  if (veil) return closeDrawer();
  if (!archiveReady()) return toast("Архив работает только в приложении");
  veil = document.createElement("div");
  veil.className = "veil";
  veil.innerHTML = `
    <section class="tray glass glass-refract arch" role="dialog" aria-modal="true" aria-label="Архив">
      <div class="tray-in">
        <section class="more-sec">
          <h4 class="drop-cap">Действия</h4>
          <div class="more-actions">
            <button type="button" class="tray-btn" data-save>Записать лист</button>
            <button type="button" class="tray-btn primary" data-new>Новый лист</button>
          </div>
        </section>
        <section class="more-sec">
          <h4 class="drop-cap">Листы</h4>
          <div class="more-actions arch-sort" role="group" aria-label="Сортировка">
            ${SORTS.map(m => `<button type="button" class="tray-btn" data-mode="${m}">${{ name: "По имени", date: "По дате", custom: "Свой порядок" }[m]}</button>`).join("")}
          </div>
          <p class="more-note" data-count></p>
          <div class="arch-list" data-list></div>
        </section>
      </div>
    </section>`;
  document.body.appendChild(veil);
  const v = veil;
  // как у ленты: заливка шторки проявляется, только когда список прокручен
  const trayEl = v.querySelector(".tray");
  trayEl.addEventListener("scroll", () => trayEl.classList.toggle("veiled", trayEl.scrollTop > 18), { passive: true });
  // каретка за стеклом мигала бы сквозь лёд и заставляла его пересчитываться
  window.dispatchEvent(new Event("caret:refresh"));

  veil.addEventListener("pointerdown", e => { if (e.target === v) closeDrawer(); });
  v.querySelector("[data-save]").addEventListener("click", openSaveDialog);
  veil.querySelector("[data-new]").addEventListener("click", async () => {
    // текущий лист уходит в архив под своим именем (или по первой строке)
    try {
      const snap = snapshot();
      if (snap.json?.content?.length && getEditorText().trim()) archiveWrite(currentName || firstLine(snap.json), snap);
      currentName = null;
      setEditorJson({ type: "doc", content: [{ type: "paragraph" }] });
      await setPlanJson(null);
      await flushDraft();
      toast("Новый лист");
      closeDrawer();
    } catch (err) {
      warnOnce("doc-new", "Новый лист не начался:", err);
      toast("Не удалось начать новый лист: " + (err?.message || err));
    }
  });

  const list = v.querySelector("[data-list]");
  const countEl = v.querySelector("[data-count]");
  const sortBtns = [...v.querySelectorAll("[data-mode]")];
  const syncSort = () => sortBtns.forEach(b => b.classList.toggle("on", b.dataset.mode === sortMode));
  sortBtns.forEach(b => b.addEventListener("click", () => {
    sortMode = b.dataset.mode;
    lsSet(SORT_KEY, sortMode);
    syncSort();
    refresh();
  }));
  syncSort();

  let dragName = null;
  refresh = async () => {
    if (veil !== v) return;
    const items = await archiveList(sortMode);
    if (veil !== v) return;
    countEl.textContent = items.length
      ? items.length + " " + plural(items.length, ["текст", "текста", "текстов"]) + " · щёлкните, чтобы вставить · правый клик — переименовать или удалить"
      : "Пока пусто";
    if (!items.length) {
      list.innerHTML = `<p class="more-note">Здесь появятся записанные листы.<br>Нажмите «Записать лист» или Контроль+ы.</p>`;
      return;
    }
    const draggable = sortMode === "custom" && items.length > 1;
    list.innerHTML = items.map((it, i) => `
      <div class="arch-row" role="button" tabindex="0" draggable="${draggable}" data-name="${esc(it.name)}" style="--i:${Math.min(i, 14)}">
        <span class="arch-name"></span>
        <span class="arch-meta"><span>${fmtDate(it.mtime)}</span><span>${kb(it.bytes || 0)}</span></span>
        <button type="button" class="arch-del" data-del aria-label="Удалить">
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.2 3.2h7.6M4.4 3.2V2h3.2v1.2M3 3.4l.5 6.4h5L9 3.4"/></svg>
        </button>
      </div>`).join("");
    list.querySelectorAll(".arch-row").forEach(row => {
      row.title = baseName(row.dataset.name);
      row.querySelector(".arch-name").textContent = baseName(row.dataset.name);
      row.addEventListener("dragstart", e => { dragName = row.dataset.name; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragName); });
      row.addEventListener("dragend", () => { dragName = null; });
      row.addEventListener("dragover", e => { if (dragName && dragName !== row.dataset.name) e.preventDefault(); });
      row.addEventListener("drop", async e => {
        e.preventDefault();
        if (!dragName || dragName === row.dataset.name) return;
        const names = items.map(x => x.name);
        names.splice(names.indexOf(dragName), 1);
        names.splice(names.indexOf(row.dataset.name), 0, dragName);
        saveArchiveOrder(names);
        refresh();
      });
      row.addEventListener("contextmenu", e => { e.preventDefault(); closeRowPop(); openRowPop(e.clientX, e.clientY, row.dataset.name); });
    });
  };

  list.addEventListener("click", e => {
    const del = e.target.closest("[data-del]");
    if (del) { deleteDoc(del.closest(".arch-row").dataset.name); return; }
    const row = e.target.closest("[data-name]");
    if (row) insertDoc(row.dataset.name);
  });
  list.addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-name]")) { e.preventDefault(); insertDoc(e.target.dataset.name); }
  });
  refresh();
}
const plural = (n, f) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; };

export function closeDrawer() {
  if (!veil) return;
  closeRowPop();
  const v = veil;
  veil = null;
  v.classList.add("gone");
  // вуаль ушла — каретке можно вернуться, если редактор всё ещё в фокусе
  window.dispatchEvent(new Event("caret:refresh"));
  setTimeout(() => v.remove(), 620);
}
export function isDrawerOpen() { return !!veil; }
