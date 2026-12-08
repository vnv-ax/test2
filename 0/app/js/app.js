// ————————————————————————————————————————————————
// app.js — обвязка интерфейса «T».
// Стол и два листа (текст и план), лента инструментов сверху,
// шторки «Файлы» и «Ещё», акценты, экспорт, печать.
// ————————————————————————————————————————————————

import { toast, lsGet, lsSet, warnOnce } from "./common.js";
import { HandMarks } from "./handmarks.js";
import { Bookmarks } from "./bookmarks.js";
import { kvLoad, keepUnreadable, kvSet } from "./storage.js";
import { rawSize } from "./idb.js";
import { load2Show, load2Done, load2Abort, load2Active } from "./loadgate.js";
import { countStats } from "./text.core.js";
import { initSmoothCaret, watchCaret } from "./caret.js";
import { softScroll, heavyDoc } from "./scroll.js";
import { getSetting, setSetting, onSettingChange, applyTheme, getTheme, getZoom, setZoom } from "./settings.js";
import { createExporter } from "./feature.export.js";
import { ctx, activeEditor, activeName } from "./ctx.js";
import { buildExtensions, typographyProps, SCROLL_PROPS, endlessSheet } from "./schema.js";
import { initPlan, openPlan, closePlan, togglePlan, flushPlan, planSettled } from "./panel.js";
import { COVER_PROPS, initShield } from "./cover.js";
import { stopAll } from "./ingest.js";
import { hotkeys } from "./schema.js";
import { ocrLang, setOcrLang, ocrCached, ocrPrepare } from "./ocr.js";
import { mdPaste, pastePlain } from "./md.paste.js";
import { openDrawer, closeDrawer, isDrawerOpen, openSaveDialog, saveArchiveQuiet } from "./drawer.js";
import { opsMarkup, analysisMarkup, runOp, openFindReplace, openReadability, openHelp } from "./features.js";
import { openFind } from "./find.js";
import { escapeHtml } from "./text.core.js";
import { openGost } from "./gost.js";
import { openSnapshots } from "./snapshots.js";
import { openModal } from "./modal.js";
import { initSpell, cleanJson } from "./spell.check.js";
import { asrLabel, asrState, onAsrChange, deleteModel, ensureModel } from "./dictate.js";

const $ = id => document.getElementById(id);
const mount = $("editor");
const PAGE_KEY = "cabinet-editor-v3";

let editorInstance = null;
let flushNow = null;

// ————— Публичное API (экспорт, файлы) —————
const textOf = ed => {
  try { return ed.state.doc.textBetween(0, ed.state.doc.content.size, "\n\n", "\n"); } catch { return ""; }
};
export function getEditorText() { return editorInstance ? textOf(editorInstance) : ""; }
export function getEditorJson() { try { return editorInstance ? cleanJson(editorInstance.getJSON()) : null; } catch { return null; } }
export function setEditorText(text) {
  if (!editorInstance) return;
  // каждая строка — абзац, как в старой версии
  const html = String(text || "").replace(/\r\n?/g, "\n").split("\n").map(l => `<p>${escapeHtml(l)}</p>`).join("");
  editorInstance.chain().focus().insertContentAt({ from: 0, to: editorInstance.state.doc.content.size }, html, { updateSelection: true }).run();
}
export function setEditorJson(json) {
  if (!editorInstance || !json) return;
  HandMarks.clear(); Bookmarks.clear();
  editorInstance.commands.setContent(json, { emitUpdate: true, errorOnInvalidContent: false });
  try { $("editorScroll").scrollTop = 0; } catch {}
}
// Истина — только когда и черновик, и план действительно записаны.
export function flushDraft() {
  return Promise.all([flushNow ? flushNow() : Promise.resolve(true), flushPlan()]).then(r => r.every(Boolean));
}

const toast2 = (m, ms) => toast(m, ms);
const fmtN = n => n.toLocaleString("ru-RU");

const scrollProgress = $("scrollProgress");
const editorScroller = $("editorScroll");
let scrollProgressRaf = 0;
function updateScrollProgress() {
  scrollProgressRaf = 0;
  if (!scrollProgress || !editorScroller) return;
  const available = editorScroller.scrollHeight - editorScroller.clientHeight;
  const progress = available > 0 ? Math.min(1, Math.max(0, editorScroller.scrollTop / available)) : 0;
  scrollProgress.style.setProperty("--scroll-progress", (progress * 100).toFixed(2) + "%");
  scrollProgress.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
}
function queueScrollProgress() {
  if (!scrollProgressRaf) scrollProgressRaf = requestAnimationFrame(updateScrollProgress);
}
editorScroller.addEventListener("scroll", queueScrollProgress, { passive: true });
window.addEventListener("resize", queueScrollProgress, { passive: true });
requestAnimationFrame(updateScrollProgress);

// ————— Счётчик у шарика прокрутки / у курсора —————
// Только основной лист. Выделено — цифры фрагмента, иначе всего документа.
const statTip = document.createElement("div");
statTip.className = "cursor-stat";
statTip.setAttribute("aria-hidden", "true");
document.body.appendChild(statTip);
let statTipOn = false;
// ————— Кегль текста листа: 14–30 px, Ctrl + и Ctrl − —————
// Хранится вместе с черновиком (fs): кегль — свойство текста, а не приложения.
let fontSize = 20;
export function getFontSize() { return fontSize; }
export function setFontSize(px, save = true) {
  fontSize = Math.min(30, Math.max(14, Math.round(px)));
  document.documentElement.style.setProperty("--editor-fs", fontSize + "px");
  const out = document.querySelector("[data-fs-out]");
  if (out) out.textContent = fontSize + " px";
  // кегль меняет раскладку строк — каретке и пометкам нужно пересчитаться
  window.dispatchEvent(new Event("resize"));
  if (save) window.dispatchEvent(new Event("tetr:dirty"));
}
document.addEventListener("keydown", e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (document.getElementById("lock") || document.querySelector(".gost-root")) return;
  // в полях диалогов плюс-минус печатается как символ
  if (e.target.closest && e.target.closest("input, textarea, select") && !e.target.closest(".ProseMirror")) return;
  if (e.key === "=" || e.key === "+" || e.key === "Add") { e.preventDefault(); setFontSize(fontSize + 1); }
  else if (e.key === "-" || e.key === "Subtract") { e.preventDefault(); setFontSize(fontSize - 1); }
});

let statText = "";
// Поиск, попрошенный пока грузился большой текст: откроется, как только лист готов
let findAfterLoad = false;

// ————— Статистика: считается в отдельном потоке, не задерживая лист.
// Результат запоминается по документу и выделению; пересчёт идёт после
// паузы в правке, поэтому печать по большому тексту не подтормаживает.
let statMemo = { doc: null, from: -1, to: -1, st: null };
let statTimer = 0, statBusy = false, statQueued = false;
let statsWorker = null;
let statRefit = null;   // пока шторка «Ещё» открыта — дотянуть кегль под новые цифры
let statCalculating = false;

try {
  statsWorker = new Worker(new URL("./stats.worker.js", import.meta.url), { type: "module" });
} catch { statsWorker = null; }

function countStatsAsync(text) {
  if (!statsWorker) return Promise.resolve(countStats(text));
  const id = Math.random();
  return new Promise(resolve => {
    const handler = e => {
      const m = e.data || {};
      if (m.id !== id) return;
      statsWorker.removeEventListener("message", handler);
      resolve(m.result && !m.result.error ? m.result : countStats(text));
    };
    statsWorker.addEventListener("message", handler);
  });
}

function statApply(st) {
  statText = fmtN(st.chars) + " / " + fmtN(st.words);
  if (moreVeil) paintStats(st);
  if (statTipOn) statTip.textContent = statText;
}

// Счёт идёт по одному: пока воркер занят, новый запрос только отмечается,
// иначе на большом листе они выстроились бы в очередь на секунды вперёд.
function requestStats() {
  if (statBusy) { statQueued = true; return; }
  const ed = ctx.main;
  if (!ed) return;
  const doc = ed.state.doc;
  const { from, to } = ed.state.selection;
  if (statMemo.doc === doc && statMemo.from === from && statMemo.to === to && statMemo.st) {
    statApply(statMemo.st);
    return;
  }
  const text = from !== to ? doc.textBetween(from, to, "\n") : ed.getText({ blockSeparator: "\n" });
  statBusy = true;
  statCalculating = true;
  if (moreVeil) paintCalculating();
  countStatsAsync(text).then(st => {
    statBusy = false;
    statCalculating = false;
    statMemo = { doc, from, to, st };
    statApply(st);
    if (statQueued) { statQueued = false; requestStats(); }
  });
}

function refreshStatText() {
  clearTimeout(statTimer);
  statTimer = setTimeout(requestStats, 300);
}

function refreshStatTextNow() {
  clearTimeout(statTimer);
  requestStats();
}

function paintStats(st) {
  if (!moreVeil) return;
  const grid = moreVeil.querySelector("[data-stats]");
  if (!grid) return;
  grid.innerHTML = STATS
    .map(([k, label]) => `<span class="stat"><b>${fmtN(st[k])}</b><i>${label}</i></span>`).join("");
  fitStatDigits();
  if (statRefit) statRefit();
}

// Большие числа не должны наползать на соседний столбик: кегль каждой
// цифры сжимается ровно настолько, чтобы она влезла в свою ячейку.
function fitStatDigits() {
  if (!moreVeil) return;
  moreVeil.querySelectorAll("[data-stats] .stat b").forEach(b => {
    b.style.fontSize = "";
    const w = b.clientWidth, full = b.scrollWidth;
    if (full > w && full > 0) b.style.fontSize = Math.max(1.15, 2.7 * w / full * .96) + "em";
  });
}

function placeAtCursor(e) {
  const r = statTip.getBoundingClientRect();
  const gap = 16;
  let x = e.clientX + gap;
  let y = e.clientY + gap - r.height / 2;
  if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - gap;
  if (y + r.height > window.innerHeight - 8) y = e.clientY - r.height - 8;
  statTip.style.left = Math.max(8, x) + "px";
  statTip.style.top = Math.max(8, y) + "px";
}

function showStatTip(e) {
  if (!statText) return;
  if (!statTipOn) {
    statTip.textContent = statText;
    statTip.classList.add("on");
    statTipOn = true;
  }
  placeAtCursor(e);
}

function hideStatTip() {
  if (!statTipOn) return;
  statTipOn = false;
  statTip.classList.remove("on");
}

// цифры появляются у курсора, пока он на шарике прокрутки
if (scrollProgress) {
  scrollProgress.addEventListener("pointerenter", showStatTip);
  scrollProgress.addEventListener("pointermove", e => { if (statTipOn) placeAtCursor(e); });
  scrollProgress.addEventListener("pointerleave", hideStatTip);
  scrollProgress.addEventListener("pointerdown", hideStatTip);
}
window.addEventListener("blur", hideStatTip);

// ————— Масштаб: через размер корневого шрифта (всё в rem) —————
let zoomPct = getZoom();

// ————— Выпадающие меню (стекло под лентой) —————
const pops = { type: $("popType"), exportP: $("popExport") };
const popOwners = { type: $("btnMarkType"), exportP: $("btnExport") };
let openPopKey = null;

function placeDrop(pop, owner) {
  const r = owner.getBoundingClientRect();
  if (pop === pops.type) {
    const ribbonRect = $("ribbon").getBoundingClientRect();
    pop.style.left = "0px";
    pop.style.top = ribbonRect.top + "px";
    pop.style.width = Math.max(0, r.left) + "px";
    pop.style.height = ribbonRect.height + "px";
    return;
  }
  const w = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
  pop.style.top = (r.bottom + 6) + "px";
}
function hidePop(k, instant) {
  const p = pops[k];
  if (p.hidden) return;
  const owner = popOwners[k];
  if (owner) owner.setAttribute("aria-expanded", "false");
  if (instant) { p.hidden = true; p.classList.remove("out"); return; }
  p.classList.add("out");
  setTimeout(() => { if (p.classList.contains("out")) { p.hidden = true; p.classList.remove("out"); } }, 230);
}
function closePops(except) {
  for (const k of Object.keys(pops)) if (k !== except) hidePop(k);
  if (!except) openPopKey = null;
}
function togglePop(key) {
  const p = pops[key];
  const willOpen = p.hidden || p.classList.contains("out");
  closePops(key);
  if (!willOpen) { hidePop(key); openPopKey = null; updateFmt(); return; }
  if (key === "type") syncTypePop();
  if (key === "exportP") buildExportPop();
  p.classList.remove("out");
  p.hidden = false;
  p.style.animation = "none"; void p.offsetWidth; p.style.animation = "";
  placeDrop(p, popOwners[key]);
  popOwners[key].setAttribute("aria-expanded", "true");
  openPopKey = key;
}
document.addEventListener("pointerdown", e => {
  if (e.target.closest(".drop") || e.target.closest(".rb")) return;
  closePops();
  setTimeout(updateFmt, 0);
});
window.addEventListener("resize", () => { if (openPopKey) placeDrop(pops[openPopKey], popOwners[openPopKey]); });
document.addEventListener("keydown", e => {
  // в открытой шторке «Ещё» стрелки листают страницы, в полях — работают как обычно
  if (moreVeil && (e.key === "ArrowLeft" || e.key === "ArrowRight") && morePager
    && !(e.target.closest && e.target.closest("input, textarea, select"))) {
    e.preventDefault();
    morePager.go(morePager.page + (e.key === "ArrowRight" ? 1 : -1));
    return;
  }
  if (e.key !== "Escape") return;
  if (moreVeil) { closeMore(); return; }
  if (isDrawerOpen()) { closeDrawer(); return; }
  closePops();
});

// кнопки ленты не крадут фокус и выделение у листа
document.querySelectorAll(".drop").forEach(d => d.addEventListener("pointerdown", e => {
  if (!e.target.closest("textarea, input")) e.preventDefault();
}));

// ————— Пометки: вид и цвет —————
const typeLabel = () => HandMarks.types[HandMarks.prefs.type] || "Подчеркнуть";
const currentMarkType = () => HandMarks.prefs.type;
const currentMarkColor = () => HandMarks.prefs.color;
// буква «М» в ленте красится текущим цветом акцента
function syncMarkGlyph() {
  document.documentElement.style.setProperty("--mark-ui", currentMarkColor());
}
const CHECK = `<span class="chk"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="m3 7.4 2.6 2.6L11 4.4"/></svg></span>`;

function buildTypePop() {
  pops.type.innerHTML = `<div class="accent-colors">` +
    HandMarks.palette.map(p => `<button type="button" class="accent-color" style="--choice:${p.c}" data-color="${p.c}" role="option" aria-label="${p.n}"></button>`).join("") +
    `</div><span class="accent-sep" aria-hidden="true"></span><div class="accent-types">` +
    Object.entries(HandMarks.types).map(([k, v]) =>
      `<button type="button" class="accent-type" role="option" data-type="${k}" aria-label="${v}"><span class="accent-symbol accent-${k}" aria-hidden="true">${"а"}</span></button>`).join("") +
    `</div><button type="button" class="accent-clear" data-clear="1" aria-label="Убрать все акценты">×<small data-n></small></button>`;
  pops.type.addEventListener("click", e => {
    if (e.target.closest("[data-clear]")) {
      const n = HandMarks.count();
      HandMarks.clear();
      toast2(n ? `Убрано акцентов: ${n}` : "Акцентов пока нет");
      closePops();
      return;
    }
    const color = e.target.closest("[data-color]");
    if (color) {
      HandMarks.setPrefs({ color: color.dataset.color });
      syncTypePop();
      closePops();
      return;
    }
    const b = e.target.closest("[data-type]");
    if (!b) return;
    HandMarks.setPrefs({ type: b.dataset.type });
    closePops();
    closePops();
  });
}
function syncTypePop() {
  const cur = currentMarkType();
  pops.type.querySelectorAll("[data-type]").forEach(b => {
    const on = b.dataset.type === cur;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  });
  const color = currentMarkColor();
  pops.type.querySelectorAll("[data-color]").forEach(b => {
    const on = b.dataset.color === color;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  });
  const n = pops.type.querySelector("[data-n]"); if (n) n.textContent = HandMarks.count() || "";
  syncMarkGlyph();
}

// ————— «Ещё» — шторка снизу, как у файлов; страницы вбок —————
let moreVeil = null;
let morePager = null;

// ————— Статистика в «Ещё»: девять показателей листа —————
// Режим «краткая» показывает три выбранных; выбор и режим запоминаются.
// Считается по выделению, если оно есть, иначе по всему листу.
const STATS = [
  ["chars", "символы"], ["charsNS", "без пробелов"], ["words", "слова"], ["sentences", "предложения"],
  ["lines", "строки"], ["unique", "уникальные"], ["read", "чтение, мин"], ["speak", "речь, мин"], ["tokens", "токены"]
];
function paintCalculating() {
  if (!moreVeil) return;
  const grid = moreVeil.querySelector("[data-stats]");
  if (!grid) return;
  grid.innerHTML = `<span class="stat calculating"><b>ВЁДЁТСЯ ПОДСЧЁТ</b><i></i></span>`;
  fitStatDigits();
}

// Цифры готовы — показать; ещё нет — пересчитать и показать, когда будут.
function renderStats() {
  if (!moreVeil) return;
  const ed = ctx.main;
  if (!ed) return;
  const { from, to } = ed.state.selection;
  const fresh = statMemo.st && statMemo.doc === ed.state.doc && statMemo.from === from && statMemo.to === to;
  // прошлые цифры показываются сразу: шторка не должна прыгать в размере,
  // пока воркер считает новые
  if (statMemo.st) paintStats(statMemo.st);
  else paintCalculating();
  if (!fresh) requestStats();
}

function moreInner() {
  const sec = (title, body, extra = "") =>
    `<section class="more-sec"><h4 class="drop-cap">${title}</h4>${body}${extra}</section>`;
  const cols = (n, inner) => `<div class="more-cols c${n}">${inner}</div>`;
  const pages = [
    ["Действия и статистика",
      cols(2,
        sec("Действия", `<div class="more-actions">
          <button type="button" class="tray-btn" data-act="doc">Документ</button>
          <button type="button" class="tray-btn" data-act="scan">Скан</button>
          <button type="button" class="tray-btn" data-act="print">Печать</button>
          <button type="button" class="tray-btn" data-act="snaps">Восстановление</button>
          <button type="button" class="tray-btn more-exit" data-act="exit">Выход</button>
        </div>`) +
        sec("Статистика", `<div class="stat-grid" data-stats></div>`))],
    ["Преобразования",
      sec("Преобразования", opsMarkup("c4"))],
    ["Анализ · Диктовка · Распознавание",
      cols(3,
        sec("Анализ", `<div class="more-actions">${analysisMarkup()}</div>`) +
        sec("Диктовка", `<div class="more-actions">
          <button type="button" class="tray-btn" data-asr="model">Модель</button>
          <button type="button" class="tray-btn" data-set="voiceCmd">Точка/абзац</button>
        </div>`,
        `<div class="asr-progress" data-asr-progress hidden><i data-asr-bar></i><span data-asr-text></span></div>`) +
        sec("Распознавание", `<div class="more-actions">
          <button type="button" class="tray-btn" data-ocr="model">Модель</button>
          <button type="button" class="tray-btn" data-lang="ru">Русский</button>
          <button type="button" class="tray-btn" data-lang="en">Английский</button>
          <button type="button" class="tray-btn" data-lang="multi">Другой</button>
        </div>`,
        `<p class="more-note" data-ocr-note hidden></p>`))],
    ["Текст и оформление",
      cols(2,
        sec("Текст", `<div class="more-actions">
          <span class="more-stepper" role="group" aria-label="Размер текста">
            <button type="button" class="zbtn" data-fs="-" aria-label="Меньше">−</button>
            <span class="fs-out" data-fs-out>${fontSize} px</span>
            <button type="button" class="zbtn" data-fs="+" aria-label="Больше">+</button>
          </span>
          <button type="button" class="tray-btn" data-set="spell">Орфография</button>
          <button type="button" class="tray-btn" data-set="typo">Типографика</button>
        </div>`) +
        sec("Оформление", `<div class="more-actions">
          <button type="button" class="tray-btn" data-th="light">Светлая</button>
          <button type="button" class="tray-btn" data-th="dark">Бархатная</button>
          <button type="button" class="tray-btn" data-th="lamp">Сталинская</button>
          <button type="button" class="tray-btn" data-set="a4">Формат А4</button>
          <span class="more-stepper" role="group" aria-label="Масштаб">
            <button type="button" class="zbtn" data-zoom="-" aria-label="Меньше">−</button>
            <output>${zoomPct}%</output>
            <button type="button" class="zbtn" data-zoom="+" aria-label="Больше">+</button>
          </span>
        </div>`))],
    ["Информация",
      sec("Информация", `<div class="more-actions">
          <button type="button" class="tray-btn" data-act="help">Управление</button>
          <button type="button" class="tray-btn" data-act="author">Автор</button>
        </div>`)]
  ];
  return `<div class="tray-grip" aria-hidden="true"></div>
  <div class="more-view">
    <div class="more-track">${pages.map(([title, body], i) =>
      `<div class="more-page" data-page="${i}" aria-label="${title}"><div class="tray-in">${body}</div></div>`).join("")}</div>
  </div>`;
}

// ————— Автор: как помочь или присоединиться —————
function openAuthor() {
  openModal(`
    <h3 class="modal-title">Автор</h3>
    <p class="modal-note">Хочешь помочь или присоединиться?</p>
    <div class="author-qr"><img src="icons/qr-author.png" alt="QR: @VNVAX"></div>`);
}

let offAsr = null;
let offFit = null;   // пересчёт кегля «Ещё» при смене размера окна

// Состояние локальной модели диктовки в шторке.
function syncAsr() {
  if (!moreVeil) return;
  const s = asrState();
  const btn = moreVeil.querySelector("[data-asr]");
  if (btn) btn.classList.toggle("on", s.state === "ready");
  const prog = moreVeil.querySelector("[data-asr-progress]");
  const downloading = s.state === "downloading";
  prog.hidden = !downloading;
  if (downloading) {
    prog.querySelector("i").style.setProperty("--p", Math.round(s.progress * 100) + "%");
    prog.querySelector("span").textContent = `GigaAM: ${s.received} / ${s.total} МБ`;
  }
}

// пакет распознавания: горит, когда уже в кэше
function syncOcr() {
  if (!moreVeil) return;
  ocrCached(ocrLang()).then(ok => {
    const btn = moreVeil && moreVeil.querySelector("[data-ocr]");
    if (btn) btn.classList.toggle("on", ok);
  }).catch(() => {});
}

function syncMore() {
  if (!moreVeil) return;
  moreVeil.querySelectorAll("[data-set]").forEach(r => {
    const on = getSetting(r.dataset.set);
    r.classList.toggle("on", on);
    r.setAttribute("aria-checked", String(on));
  });
  moreVeil.querySelectorAll("[data-th]").forEach(b => b.classList.toggle("on", b.dataset.th === getTheme()));
  moreVeil.querySelectorAll("[data-lang]").forEach(b => b.classList.toggle("on", b.dataset.lang === ocrLang()));
  const out = moreVeil.querySelector("output"); if (out) out.textContent = zoomPct + "%";
  const fsOut = moreVeil.querySelector("[data-fs-out]"); if (fsOut) fsOut.textContent = fontSize + " px";
  syncAsr();
  syncOcr();
}

function closeMore() {
  if (!moreVeil) return;
  const v = moreVeil;
  moreVeil = null;
  morePager = null;
  statRefit = null;
  if (offAsr) { offAsr(); offAsr = null; }
  if (offFit) { window.removeEventListener("resize", offFit); offFit = null; }
  v.classList.add("gone");
  setTimeout(() => v.remove(), 560);
}

// Выход: сначала запись черновика и плана, затем команда оболочке.
async function exitApp() {
  stopAll();
  await flushDraft();
  const wv = window.chrome && window.chrome.webview;
  if (wv) wv.postMessage({ cmd: "exit" }); else window.close();
}

function openMore() {
  if (moreVeil) { closeMore(); return; }
  closePops();
  const veil = document.createElement("div");
  veil.className = "veil";
  veil.id = "moreDrawer";
  veil.innerHTML = `<section class="tray pager" role="dialog" aria-modal="true" aria-label="Ещё">${moreInner()}</section>`;
  document.body.appendChild(veil);
  moreVeil = veil;
  renderStats();
  syncMore();
  offAsr = onAsrChange(syncAsr);

  // ————— Страницы вбок: перетаскивание с живым следованием, колесо/трекпад,
  // клик по половинам панели, стрелки. Движение — transform, как у листов. —————
  const tray = veil.querySelector(".tray");
  const view = veil.querySelector(".more-view");
  const track = veil.querySelector(".more-track");
  const last = track.children.length - 1;
  let page = 0, swipedAt = 0;
  // как у ленты: заливка проявляется, только когда активная страница прокручена
  const veilCheck = () => {
    const pg = track.children[page];
    tray.classList.toggle("veiled", !!pg && pg.scrollTop > 18);
  };
  track.querySelectorAll(".more-page").forEach(pg => pg.addEventListener("scroll", veilCheck, { passive: true }));
  const render = () => { track.style.transform = `translateX(${-page * 100}%)`; veilCheck(); };
  const go = n => { page = Math.max(0, Math.min(last, n)); render(); };
  morePager = { go, get page() { return page; } };

  // кегль страниц подгоняется под самую заполненную: на ней всё влезает в карточку
  // без прокрутки, остальные страницы прижаты к верху. Две примерки: перенос строк
  // меняет высоту. Границы — от 11.5 до 17.5px на страницу.
  const fitMore = () => {
    if (!moreVeil || !moreVeil.isConnected) return;
    const pages = [...track.children];
    const sample = () => pages.reduce((r, pg) => {
      const inn = pg.querySelector(".tray-in");
      return inn ? Math.min(r, pg.clientHeight / Math.max(1, inn.offsetHeight)) : r;
    }, 1);
    tray.style.fontSize = "";
    const base = parseFloat(getComputedStyle(tray).fontSize) || 16;
    let fs = Math.max(11.5, Math.min(17.5, base * sample()));
    tray.style.fontSize = fs + "px";
    fs = Math.max(11.5, Math.min(17.5, fs * sample()));
    tray.style.fontSize = fs + "px";
  };
  fitMore();
  // примерка идёт до цифр: когда они придут, кегль дотянется за ними
  statRefit = () => { fitMore(); fitStatDigits(); };
  renderStats();
  window.addEventListener("resize", fitMore);
  offFit = fitMore;
  if (document.fonts?.ready) document.fonts.ready.then(fitMore);

  // перетаскивание: указатель захватывается вьюпортом, страницы следуют за пальцем/мышью
  let drag = null;
  view.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest("button, input, textarea, select, a")) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
    try { view.setPointerCapture(e.pointerId); } catch { }
  });
  view.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved) {
      if (Math.abs(dx) < 9) return;
      if (Math.abs(e.clientY - drag.y) > Math.abs(dx) * 1.6) { drag = null; return; }
      drag.moved = true;
    }
    const edge = (page === 0 && dx > 0) || (page === last && dx < 0);
    track.style.transition = "none";
    track.style.transform = `translateX(calc(${-page * 100}% + ${Math.round(dx * (edge ? .32 : 1))}px))`;
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const { x, y, moved } = drag;
    drag = null;
    track.style.transition = "";
    const dx = e.clientX - x, dy = e.clientY - y;
    if (moved) swipedAt = Date.now();
    if (moved && Math.abs(dx) > Math.max(52, view.clientWidth * .06) && Math.abs(dx) > Math.abs(dy) * 1.2)
      go(page + (dx < 0 ? 1 : -1));
    else render();
  };
  view.addEventListener("pointerup", endDrag);
  view.addEventListener("pointercancel", endDrag);

  // колесо/трекпад над шторкой — листание вбок; пока страница сама
  // прокручивается по вертикали, вертикальное колесо оставляем ей
  let wheelAcc = 0, wheelT = 0;
  tray.addEventListener("wheel", e => {
    const pg = track.children[page];
    const vertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
    if (vertical && pg && pg.scrollHeight > pg.clientHeight + 2) return;
    e.preventDefault();
    let d = vertical ? e.deltaY : e.deltaX;
    if (e.deltaMode === 1) d *= 16;
    else if (e.deltaMode === 2) d *= (pg ? pg.clientHeight : 400);
    const now = Date.now();
    if (now - wheelT > 500) wheelAcc = 0;
    wheelT = now;
    wheelAcc += d;
    if (Math.abs(wheelAcc) > 60) { go(page + (wheelAcc > 0 ? 1 : -1)); wheelAcc = 0; }
  }, { passive: false });

  // клик по левой либо правой половине панели — к соседней странице
  view.addEventListener("click", e => {
    if (Date.now() - swipedAt < 450) return;
    if (e.target.closest("button, input, textarea, select, output, a")) return;
    const r = view.getBoundingClientRect();
    go(page + (e.clientX - r.left < r.width / 2 ? -1 : 1));
  });
  render();

  veil.addEventListener("pointerdown", e => { if (e.target === veil) closeMore(); });
  veil.addEventListener("click", async e => {
    const act = e.target.closest("[data-act]");
    if (act) {
      closeMore();
      if (act.dataset.act === "print") printSheet(activeName());
      else if (act.dataset.act === "doc") openGost();
      else if (act.dataset.act === "snaps") openSnapshots();
      else if (act.dataset.act === "help") openHelp();
      else if (act.dataset.act === "author") openAuthor();
      else if (act.dataset.act === "scan") $("btnScan").click();
      else if (act.dataset.act === "exit") exitApp();
      return;
    }
    const fsBtn = e.target.closest("[data-fs]");
    if (fsBtn) { setFontSize(fontSize + (fsBtn.dataset.fs === "+" ? 1 : -1)); syncMore(); return; }
    const op = e.target.closest("[data-op]");
    if (op) { runOp(op.dataset.op); return; }
    const asr = e.target.closest("[data-asr]");
    if (asr) {
      if (asrState().state === "ready") toast2("Модель загружена");
      else ensureModel(true).catch(err => toast2("Не получилось: " + (err?.message || err), 4000));
      return;
    }
    const ob = e.target.closest("[data-ocr]");
    if (ob) {
      const note = moreVeil.querySelector("[data-ocr-note]");
      if (await ocrCached()) { toast2("Пакет уже загружен"); syncMore(); return; }
      note.hidden = false;
      try {
        await ocrPrepare({
          download: (f, t) => { note.hidden = false; note.textContent = t || ""; },
          status: t => { note.hidden = false; note.textContent = t || ""; }
        });
        toast2("Пакет распознавания загружен");
      } catch (err) { toast2("Не получилось: " + (err?.message || err), 4000); }
      note.hidden = true;
      syncMore();
      return;
    }
    const th = e.target.closest("[data-th]");
    if (th) { applyTheme(th.dataset.th); syncMore(); return; }
    const ol = e.target.closest("[data-lang]");
    if (ol) { setOcrLang(ol.dataset.lang); syncMore(); return; }
    const z = e.target.closest("[data-zoom]");
    if (z) {
      zoomPct = Math.min(130, Math.max(70, zoomPct + (z.dataset.zoom === "+" ? 5 : -5)));
      setZoom(zoomPct);
      syncMore();
      return;
    }
    const row = e.target.closest("[data-set]");
    if (!row) return;
    setSetting(row.dataset.set, !getSetting(row.dataset.set));
    syncMore();
  });
}

// ————— Экспорт и печать —————
const exporter = createExporter();
function buildExportPop() {
  const fm = (which) => ["txt|Текст|.txt", "md|Markdown|.md", "docx|Word|.docx", "pdf|PDF|.pdf"].map(s => {
    const [f, n, x] = s.split("|");
    return `<button type="button" class="di" data-which="${which}" data-format="${f}">${n}<small>${x}</small></button>`;
  }).join("");
  const planHas = ctx.plan && textOf(ctx.plan).trim();
  pops.exportP.innerHTML = `<div class="drop-cap">Основной лист</div>${fm("main")}` +
    (planHas ? `<div class="drop-sep"></div><div class="drop-cap">План и тезисы</div>${fm("plan")}` : "");
}
pops.exportP.addEventListener("click", e => {
  const b = e.target.closest("[data-format]");
  if (!b) return;
  closePops();
  const ed = b.dataset.which === "plan" ? ctx.plan : ctx.main;
  const doc = { text: textOf(ed), json: ed.getJSON() };
  if (!String(doc.text).trim()) return toast2("Лист пуст — нечего выгружать");
  toast2("Готовим файл…");
  exporter.run(doc, b.dataset.format)
    .then(() => toast2("Записан файл: " + b.dataset.format.toUpperCase()))
    .catch(err => toast2("Не получилось: " + (err?.message || err)));
});

function printSheet(which) {
  const ed = which === "plan" ? ctx.plan : ctx.main;
  if (!ed || !textOf(ed).trim()) return toast2("Лист пуст — нечего печатать");
  flushDraft();
  document.documentElement.dataset.print = which;
  setTimeout(() => { try { window.print(); } catch {} }, 80);
}
window.addEventListener("afterprint", () => { delete document.documentElement.dataset.print; });

// ————— Лента форматирования: всегда видна, без всплывающих панелей —————
function anySelection() {
  for (const k of ["main", "plan"]) {
    const ed = ctx[k];
    if (!ed || (k === "plan" && !ctx.planOpen)) continue;
    if (ed.state.selection.from !== ed.state.selection.to && ed.isFocused) return true;
  }
  return false;
}
function updateFmt() {
  syncActive();
}
function ctxSelAny() {
  return ["main", "plan"].some(k => ctx[k] && ctx[k].state.selection.from !== ctx[k].state.selection.to);
}

const syncActive = () => {
  const ed = activeEditor();
  if (!ed) return;
  document.querySelectorAll("[data-fmt]").forEach(btn => {
    const k = btn.dataset.fmt;
    let on = false;
    try {
      if (k === "bold") on = ed.isActive("bold");
      else if (k === "italic") on = ed.isActive("italic");
      else if (k === "underline") on = ed.isActive("underline");
      else if (k === "strike") on = ed.isActive("strike");
      else if (k === "hilite") on = ed.isActive("highlight");
      else if (k === "h2") on = ed.isActive("heading", { level: 2 });
      else if (k === "h3") on = ed.isActive("heading", { level: 3 });
      else if (k === "p") on = ed.isActive("paragraph") && !ed.isActive("bulletList") && !ed.isActive("orderedList") && !ed.isActive("blockquote");
      else if (k === "ul") on = ed.isActive("bulletList");
      else if (k === "ol") on = ed.isActive("orderedList");
      else if (k === "quote") on = ed.isActive("blockquote");
    } catch {}
    btn.classList.toggle("on", on);
    if (btn.hasAttribute("aria-pressed")) btn.setAttribute("aria-pressed", String(on));
  });
};

const FMT = {
  bold: c => c.toggleBold().run(),
  italic: c => c.toggleItalic().run(),
  underline: c => c.toggleUnderline().run(),
  strike: c => c.toggleStrike().run(),
  hilite: c => c.toggleHighlight({ color: currentMarkColor() }).run(),
  p: c => c.setParagraph().run(),
  h2: c => c.toggleHeading({ level: 2 }).run(),
  h3: c => c.toggleHeading({ level: 3 }).run(),
  ul: c => c.toggleBulletList().run(),
  ol: c => c.toggleOrderedList().run(),
  quote: c => c.toggleBlockquote().run(),
  undo: c => c.undo().run(),
  redo: c => c.redo().run()
};
document.querySelectorAll("[data-fmt]").forEach(btn =>
  btn.addEventListener("click", () => {
    const ed = activeEditor();
    const fn = FMT[btn.dataset.fmt];
    if (ed && fn) { fn(ed.chain().focus()); syncActive(); }
  }));

// ————— Акцент по выделенному тексту: F1 ставит или снимает, F3 снимает все —————
function toggleMark() {
  if (!editorInstance) return;
  if (activeEditor() !== editorInstance) return toast2("Выделите текст на основном листе", 2200);
  const { from, to } = editorInstance.state.selection;
  if (from === to) return toast2("Выделите текст", 1800);
  HandMarks.toggle(from, to, { type: currentMarkType(), color: currentMarkColor() });
}
// Контроль+Шифт+М — вставка из буфера без всякого форматирования
window.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyM") {
    e.preventDefault();
    pastePlain(activeEditor());
  }
  if (e.key === "F1") { e.preventDefault(); toggleMark(); }
  if (e.key === "F3") { e.preventDefault(); HandMarks.clear(); toast2("Пометки удалены", 1400); }
});
$("btnMarkType").addEventListener("click", () => togglePop("type"));

// ————— Запуск главного редактора —————
function editorFail(err) {
  warnOnce("editor", "Редактор не запустился:", err);
  window.__tetrEditorReady = true;
  window.TetrBoot && window.TetrBoot.mark("editor");
  toast2("Редактор не запустился — см. консоль");
}

function init() {
  const { Editor } = window.TipTapLib;
  const editor = new Editor({
    element: mount,
    extensions: buildExtensions("Ввод", [HandMarks.extension(), Bookmarks.extension(), hotkeys()]),
    editorProps: { ...typographyProps(), ...SCROLL_PROPS, ...COVER_PROPS, handlePaste: (view, event, slice) => mdPaste(editor, view, event, slice, COVER_PROPS.handlePaste), attributes: { spellcheck: "false" } },
    content: ""
  });
  editorInstance = editor;
  ctx.main = editor;
  initShield();
  try { window.TEditor = editor; } catch {}

  initSmoothCaret();
  watchCaret(editor);
  softScroll($("editorScroll"));
  endlessSheet($("editorScroll"), $("sheetMain"));
  initPlan();

  // клик по пустой бумаге вокруг текста — курсор в конец
  $("sheetMain").addEventListener("pointerdown", e => {
    if (e.target.closest(".ProseMirror, .bm-pin, .sheet-grip")) return;
    e.preventDefault();
    editor.commands.focus("end");
  });

  // ——— черновик ———
  let saveTimer = 0;
  // Пока черновик не прочитан, ничего не записываем: иначе пустой лист
  // (сохранение до ввода пароля) перезаписал бы сохранённый текст.
  let draftLoaded = false;
  flushNow = () => {
    clearTimeout(saveTimer);
    if (!draftLoaded) return Promise.resolve(false);
    // как в старой версии: только JSON текста (без окраски орфографии), пометки и закладки
    const payload = JSON.stringify({
      json: cleanJson(editor.getJSON()),
      fs: fontSize,
      marks: HandMarks.serialize(),
      bookmarks: Bookmarks.serialize()
    });
    return kvSet(PAGE_KEY, payload, "черновик").then(() => true, () => false);
  };
  const queueSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flushNow, 700); };
  // Пометки и комментарии не меняют документ TipTap, поэтому сами по себе
  // не создают событие update. Сохраняем их явно.
  HandMarks.onChange = queueSave;
  window.addEventListener("tetr:dirty", queueSave);   // кегль и другие правки вне текста
  let draftFs = 0;
  Bookmarks.onChange = queueSave;

  // ——— орфография ———
  const spell = initSpell(editor);

  // ——— события обоих листов ———
  const wire = (which, ed) => {
    ed.on("update", () => { syncActive(); if (which === "main") { refreshStatText(); queueScrollProgress(); } });
    ed.on("selectionUpdate", () => { updateFmt(); syncActive(); if (which === "main") refreshStatText(); });
    ed.on("focus", () => { ctx.last = which; updateFmt(); syncActive(); });
    ed.on("blur", () => setTimeout(updateFmt, 0));
  };
  wire("main", editor);
  if (ctx.plan) wire("plan", ctx.plan);
  refreshStatTextNow();
  // Правка текстом — черновик и проверка орфографии; окраска слов — только проверка.
  editor.on("update", () => {
    if (spell.applying()) return;   // окраска слов орфографии — не правка текста
    queueSave();
    spell.schedule();
  });
  window.addEventListener("plan:toggle", () => { updateFmt(); });

  // ——— закладки ———
  // с контролом — не ставить, а переходить к следующей по кругу
  let bmCycle = -1;
  const jumpBookmark = () => {
    const items = Bookmarks.items().slice().sort((a, b) => a.from - b.from);
    if (!items.length) return toast2("Закладок пока нет", 2200);
    bmCycle = (bmCycle + 1) % items.length;
    const it = items[bmCycle];
    const sc = $("editorScroll");
    try {
      const r = sc.getBoundingClientRect();
      const coords = editor.view.coordsAtPos(it.from);
      const top = coords.top - r.top + sc.scrollTop - r.height * .35;
      sc.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    } catch {}
    const host = document.querySelector(`.bm-host[data-bm-id="${it.id}"]`);
    if (host) { host.classList.add("bm-hop"); setTimeout(() => host.classList.remove("bm-hop"), 1300); }
  };
  $("btnBookmark").addEventListener("click", e => {
    if (e.ctrlKey || e.metaKey) return jumpBookmark();
    if (activeEditor() !== editor) return toast2("Закладки ставятся на основном листе", 2200);
    const { from, to } = editor.state.selection;
    if (from === to) return toast2("Выделите текст — закладка встанет на него");
    const hit = Bookmarks.items().find(m => from <= m.to && to >= m.from);
    if (hit) return Bookmarks.open(hit.id);
    const id = Bookmarks.add(from, to);
    id && Bookmarks.open(id);
  });
  window.addEventListener("bm-toast", e => toast2(e.detail, 1800));

  // ——— появление листа при запуске: магнит ———
  // Только при запуске, один раз. Пока черновик читается, текст и лента
  // невидимы; когда он готов, абзацы притягиваются на место с разных сторон
  // (через один — слева и справа, с лёгким перелётом и возвратом, как магнитом),
  // а группы кнопок ленты съезжают сверху. Движется только transform и opacity.
  const PULL = "cubic-bezier(.2,.8,.3,1.14)";
  $("app").classList.add("launching");
  let loadDone = false, pendingFocus = false;
  function revealBlocks() {
    const app = $("app");
    // только первый экран абзацев: мерить все абзацы миллионного текста незачем
    const blocks = [...document.querySelectorAll("#editor .ProseMirror > *")]
      .slice(0, 160)
      .filter(el => el.getBoundingClientRect().top < window.innerHeight).slice(0, 60);
    app.classList.remove("launching");
    blocks.forEach((el, i) => el.animate(
      [{ opacity: 0, transform: "translate(" + (i % 2 ? 64 : -64) + "px," + (i % 3 ? 0 : 18) + "px)" }, { opacity: 1, transform: "none" }],
      { duration: 860, delay: 380 + Math.min(i, 24) * 38, easing: PULL, fill: "backwards" }));
    document.querySelectorAll(".ribbon .rg").forEach((el, i) => el.animate(
      [{ opacity: 0, transform: "translateY(-26px)" }, { opacity: 1, transform: "none" }],
      { duration: 760, delay: 120 + i * 70, easing: PULL, fill: "backwards" }));
  }

  // ——— загрузка черновика ———
  // Запись, которую не удалось прочесть или разобрать, сначала сохраняется
  // как резервная копия: рабочий ключ можно перезаписывать только после этого.
  // Большой текст после пароля грузится под вторым экраном загрузки: за ним
  // прогревается всё — разбор листа, пометки, закладки, план, орфография.
  // Экран уходит один раз, когда за ним уже ничего не считается: то, что
  // видит человек после экрана, не тормозит.
  const LOAD2_LIMIT = 262144;   // четверть мегабайта шифрозаписи — уже большой текст
  const LOAD2_HOLD_MS = 15000;  // предел ожидания прогрева: дольше не держим
  const raf2 = () => Promise.race([
    new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))),
    new Promise(r => setTimeout(r, 400))
  ]);
  const waitMs = ms => new Promise(r => setTimeout(r, ms));
  // Пароль введён. До этого второй экран не показывается вовсе: замок со своим
  // полем должен оставаться на виду и в работе.
  const unlockedOnce = new Promise(resolve => {
    if (!document.getElementById("lock")) return resolve();
    window.addEventListener("unlocked", () => resolve(), { once: true });
  });
  (async () => {
    let gated = false;
    const t0 = performance.now();
    const log = msg => window.__tetrLog && window.__tetrLog("load: " + msg + " (" + Math.round(performance.now() - t0) + " ms)");
    try {
      const bytes = await rawSize(PAGE_KEY);
      gated = bytes > LOAD2_LIMIT;
      log(gated ? "черновик " + Math.round(bytes / 1024) + " КБ — экран загрузки" : "черновик мал");
      if (gated) { await unlockedOnce; await load2Show(); log("кольцо показано"); }   // кольцо, как при запуске
      const res = await kvLoad(PAGE_KEY);
      log("прочитан");
      if (res.unreadable) await keepUnreadable(PAGE_KEY, "Черновик");
      else if (res.value !== null) {
        const d = JSON.parse(res.value || "null");
        if (d) {
          if (d.json) editor.commands.setContent(d.json, { emitUpdate: false, errorOnInvalidContent: false });
          HandMarks.restore(d.marks || null);
          Bookmarks.restore(d.bookmarks || null);
          if (d.fs) draftFs = d.fs;
          log("лист разобран");
        }
      }
    } catch (err) {
      warnOnce("draft", "Черновик не восстановился:", err);
      await keepUnreadable(PAGE_KEY, "Черновик");
    }
    if (draftFs) setFontSize(draftFs, false);
    draftLoaded = true;
    refreshStatTextNow(); queueScrollProgress();
    syncActive(); spell.schedule();
    // прогрев: два кадра на раскладку слоёв пометок и закладок, затем каретка
    await raf2();
    Bookmarks.relayout(); HandMarks.relayout();
    await raf2();
    window.dispatchEvent(new Event("caret:refresh"));
    window.__tetrDraftReady = true;
    window.dispatchEvent(new Event("tetr:draft-ready"));   // план грузится следом
    log("пометки и закладки разложены");
    // второй лист и первый проход орфографии — тоже за экраном
    await Promise.race([
      Promise.all([planSettled(), spell.firstPass()]),
      waitMs(LOAD2_HOLD_MS)
    ]);
    log("план и орфография готовы");
    await raf2();
    window.dispatchEvent(new Event("caret:refresh"));
    await raf2();   // всё разложено — дать браузеру нарисовать кадр
    window.__tetrEditorReady = true;
    window.TetrBoot && window.TetrBoot.mark("editor");
    loadDone = true;
    // каретка встаёт на место ещё за экраном: лист не уезжает на глазах
    if (!document.getElementById("lock")) { pendingFocus = false; focusEnd(); }
    log("каретка");
    await raf2();
    if (gated) await load2Done();
    else await load2Abort();   // экран не открывался — на всякий случай
    revealBlocks();
    // каретка появляется на листе, когда магнитная анимация доиграла:
    // последний блок стартует на 380+24*38 мс и едет 860 мс
    setTimeout(focusEnd, 380 + 24 * 38 + 860 + 80);
    log("лист открыт");
    // сколько в листе узлов и какая у него высота: по этому видно, тяжёлый ли DOM
    try {
      const dom = editor.view.dom;
      log("лист: " + dom.querySelectorAll("*").length + " узлов, " + Math.round($("sheetMain").getBoundingClientRect().height / 1000) + " тыс. px");
    } catch {}
    if (pendingFocus) setTimeout(focusEnd, 0);   // замок ещё не ушёл — встанет после
    if (findAfterLoad) setTimeout(() => { if (findAfterLoad) { findAfterLoad = false; openFind(); } }, 60);
  })();

  const focusEnd = () => {
    if (!loadDone) { pendingFocus = true; return; }   // ещё грузится — встанет после
    if (document.getElementById("lock")) { pendingFocus = true; return; }   // замок ещё уходит
    pendingFocus = false;
    if (!matchMedia("(pointer: fine)").matches || ctx.planOpen) return;
    try {
      // На большом листе каретка встаёт там, где стоит лист: прыжок в конец
      // миллионного текста — это прокрутка на полмиллиона пикселей и
      // раскладка всего хвоста. Продолжать с конца — привычка маленького текста.
      editor.commands.focus(heavyDoc(editor) ? undefined : "end");
    } catch {}
  };
  window.addEventListener("tetr:revealed", () => setTimeout(focusEnd, 400));
}

// ————— Кнопки ленты —————
$("btnSettings").addEventListener("click", openMore);
$("btnExport").addEventListener("click", () => togglePop("exportP"));
$("btnPlan").addEventListener("click", togglePlan);
$("btnDrawer").addEventListener("click", () => { closePops(); flushDraft(); openDrawer(); });
buildTypePop();
syncMarkGlyph();

// ——— лента: завеса появляется, только когда лист уезжает под неё ———
// как у readwise: над пустым столом меню прозрачное, при прокрутке — мягкая плёнка
{
  const rib = $("ribbon");
  let ribRaf = 0;
  const ribCheck = () => {
    ribRaf = 0;
    const under = ["editorScroll", "planScroll"].some(id => {
      const sc = $(id);
      return sc && sc.scrollTop > 18;
    });
    rib.classList.toggle("veiled", under);
  };
  ["editorScroll", "planScroll"].forEach(id => {
    const sc = $(id);
    if (sc) sc.addEventListener("scroll", () => { if (!ribRaf) ribRaf = requestAnimationFrame(ribCheck); }, { passive: true });
  });
  ribCheck();
}

// Ctrl+F — поиск по листу: лента под лентой меню; Ctrl+H — найти и заменить
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyF") {
    if (document.getElementById("lock") || document.querySelector(".gost-root")) return;
    e.preventDefault();
    // большой текст ещё грузится под полоской: откроем поиск, как только лист готов
    if (load2Active()) { findAfterLoad = true; return; }
    openFind();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "h" || e.key === "р")) {
    e.preventDefault();
    if (document.getElementById("lock") || document.querySelector(".gost-root") || load2Active()) return;
    openFindReplace();
  }
});
// Ctrl+S — как в старой версии: записать лист в архив (диалог с именем)
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "ы")) {
    e.preventDefault();
    if (document.getElementById("lock") || document.querySelector(".gost-root") || load2Active()) return;
    openSaveDialog();
  }
});
// Черновик пишется всегда; лист, взятый из архива, ещё и перезаписывается в свой файл.
const saveAll = () => { flushDraft(); saveArchiveQuiet(); };
window.addEventListener("pagehide", saveAll);
document.addEventListener("visibilitychange", () => { if (document.hidden) saveAll(); });
// Оболочка вызывает перед закрытием окна: черновик и план успевают записаться.
window.__tetrFlush = () => flushDraft().then(ok => { saveArchiveQuiet(); return ok; });

// ————— Старт —————
if (!mount || !window.TipTapLib) editorFail(new Error(!mount ? "нет #editor" : "tiptap не загрузился"));
else init();

window.__tetrUiReady = true;
window.__tetrLog && window.__tetrLog("app: modules ready");
window.TetrBoot && window.TetrBoot.mark("ui");
