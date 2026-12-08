// ————————————————————————————————————————————————
// find.js — поиск по листу (Ctrl+F).
// Строка поиска — лента поверх ленты меню: разворачивается сверху тем же
// движением, что уведомление. Поиск — по Enter (не при наборе): экран
// доезжает до совпадения, текущее подсвечивается плашкой на листе; курсор
// остаётся в строке. Enter — дальше, Shift+Enter — назад, по кругу;
// стрелки-кнопки рядом со счётчиком — то же самое. Esc или клик мимо закрывают.
// Текст не меняет — только находит.
// ————————————————————————————————————————————————

import { activeEditor } from "./ctx.js";
import { lineRects } from "./marks.geometry.js";

let bar = null, input = null, countEl = null, caseBtn = null;
let mark = null, markHost = null, scroller = null, offScroll = null;
let markBase = null;   // с какой прокрутки считана плашка — для сдвига при прокрутке
let matches = [];
let idx = -1;
let query = "";
let caseSensitive = false;
let raf = 0;
let closeTimer = 0;

function ensureBar() {
  if (bar) return;
  bar = document.createElement("div");
  bar.className = "find-bar";
  bar.hidden = true;   // строка заведена, но не открыта — иначе первый Ctrl+F решал бы, что она уже на экране
  bar.setAttribute("role", "search");
  bar.innerHTML =
    '<input class="find-input" type="text" placeholder="Найти…" spellcheck="false" autocomplete="off">' +
    '<span class="find-count">—</span>' +
    '<button type="button" class="find-step" data-dir="-1" aria-label="К предыдущему">←</button>' +
    '<button type="button" class="find-step" data-dir="1" aria-label="К следующему">→</button>' +
    '<button type="button" class="find-case" aria-label="Учитывать регистр" aria-pressed="false">Аа</button>';
  document.body.appendChild(bar);
  input = bar.querySelector(".find-input");
  countEl = bar.querySelector(".find-count");
  caseBtn = bar.querySelector(".find-case");

  // поиск не при наборе: запрос готов — Enter
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeFind(); return; }
    if (e.key === "Enter") {
      e.preventDefault();
      const dir = e.shiftKey ? -1 : 1;
      if (input.value !== query) search();
      jump(dir);
    }
  });
  bar.addEventListener("click", e => {
    const step = e.target.closest(".find-step");
    if (step) {
      if (input.value !== query) search();
      jump(Number(step.dataset.dir) || 1);
      return;
    }
    if (e.target === caseBtn) {
      caseSensitive = !caseSensitive;
      caseBtn.classList.toggle("on", caseSensitive);
      caseBtn.setAttribute("aria-pressed", String(caseSensitive));
      search();
      if (matches.length) { idx = 0; render(); showMatch(matches[0]); }
    }
  });
  // клик мимо строки — закрыть, как у всех всплывающих
  document.addEventListener("pointerdown", e => {
    if (!openNow()) return;
    if (bar.contains(e.target)) return;
    if (markHost && markHost.contains(e.target)) return;
    closeFind();
  }, true);
}

const openNow = () => bar && !bar.hidden;

// ————— плашка текущего совпадения на листе —————
function ensureMark() {
  if (markHost) return;
  markHost = document.createElement("div");
  markHost.className = "find-layer";
  markHost.setAttribute("aria-hidden", "true");
  document.body.appendChild(markHost);
  mark = document.createElement("i");
  markHost.appendChild(mark);
}

// Лист, по которому искать: нужен и первой же подсветке, и доезду до
// совпадения — без него первый Enter только подсвечивал плашку за экраном.
function findScroller() {
  const ed = activeEditor();
  const sc = ed && ed.view ? (ed.view.dom.closest(".scroller") || null) : null;
  if (sc && sc !== scroller) {
    if (offScroll) { offScroll(); offScroll = null; }
    scroller = sc;
  }
  if (scroller && !offScroll) {
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (openNow()) shiftMark(); }); };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    offScroll = () => scroller.removeEventListener("scroll", onScroll);
  }
  return scroller;
}

// Плашка висит в неподвижном слое, поэтому при прокрутке она не считается
// заново каждый кадр — только сдвигается тем же ходом, что и текст. Это
// одно свойство transform вместо десятка измерений на кадр.
function shiftMark() {
  if (!markBase || !scroller || !openNow()) return;
  const dy = scroller.scrollTop - markBase.scrollTop;
  if (Math.abs(dy) > markBase.viewH) {   // совпадение уехало за экран — пересчитать честно
    if (matches[idx]) showMatch(matches[idx]);
    return;
  }
  mark.style.transform = dy ? `translate3d(0, ${-dy}px, 0)` : "";
}

function showMatch(m) {
  const ed = activeEditor();
  if (!ed || !m) { hideMark(); return; }
  ensureMark();
  const sc = findScroller();
  let boxes = [];
  try { boxes = lineRects(ed.view, m.from, m.to); } catch {}
  if (!boxes.length) { hideMark(); return; }
  const b = boxes[0];   // плашка — на первой строке совпадения
  mark.style.transform = "";
  mark.style.left = Math.round(b.left) + "px";
  mark.style.top = Math.round(b.top) + "px";
  mark.style.width = Math.round(b.right - b.left) + "px";
  mark.style.height = Math.round(b.bottom - b.top) + "px";
  markBase = sc ? { scrollTop: sc.scrollTop, viewH: sc.clientHeight } : null;
  markHost.classList.add("on");
}

function hideMark() {
  markBase = null;
  if (markHost) markHost.classList.remove("on");
}

// Экран доезжает до совпадения сам; редактор не получает фокус —
// каретка остаётся в строке поиска.
function scrollToMatch(m) {
  const ed = activeEditor();
  const sc = findScroller();
  if (!ed || !sc) { showMatch(m); return; }
  try {
    const coords = ed.view.coordsAtPos(m.from);
    const r = sc.getBoundingClientRect();
    const top = coords.top - r.top + sc.scrollTop - r.height * .35;
    sc.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  } catch {}
  setTimeout(() => { if (openNow() && matches[idx]) showMatch(matches[idx]); }, 380);
}

function render() {
  if (!countEl) return;
  countEl.textContent = !query ? "—" : (matches.length ? `${idx + 1} из ${matches.length}` : "нет");
}

// dir: 1 — следующая, -1 — предыдущая; по кругу
function jump(dir) {
  if (!matches.length) { idx = -1; render(); return; }
  idx = (idx + dir + matches.length) % matches.length;
  render();
  scrollToMatch(matches[idx]);
}

// Совпадения ищутся по абзацам активного листа
function search() {
  query = input.value;
  matches = [];
  idx = -1;
  const q = query;
  if (q) {
    const needle = caseSensitive ? q : q.toLowerCase();
    if (needle) {
      const ed = activeEditor();
      if (ed) {
        try {
          ed.state.doc.descendants((node, pos) => {
            if (!node.isTextblock) return true;
            const hay = caseSensitive ? node.textContent : node.textContent.toLowerCase();
            let i = 0;
            while ((i = hay.indexOf(needle, i)) !== -1) {
              matches.push({ from: pos + 1 + i, to: pos + 1 + i + q.length });
              i += needle.length;
            }
            return true;
          });
        } catch {}
      }
    }
  }
  render();
}

export function openFind() {
  ensureBar();
  clearTimeout(closeTimer);   // строка может ещё хранить след закрытия — не закрывать её заново
  bar.hidden = false;
  if (openNow() && bar.classList.contains("on")) { input.focus(); input.select(); return; }
  // в строку сразу попадает выделенный текст — как в больших редакторах
  const ed = activeEditor();
  if (ed) {
    try {
      const { from, to } = ed.state.selection;
      if (to > from) {
        const t = ed.state.doc.textBetween(from, to, " ");
        if (t.trim()) input.value = t.replace(/\s+/g, " ").trim().slice(0, 120);
      }
    } catch {}
  }
  query = "";
  matches = [];
  idx = -1;
  render();
  requestAnimationFrame(() => {
    bar.classList.add("on");
    input.focus();
    input.select();
  });
}

export function closeFind() {
  if (!openNow()) return;
  bar.classList.remove("on");
  const b = bar;
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => { if (b && !b.classList.contains("on")) b.hidden = true; }, 430);
  hideMark();
  if (offScroll) { offScroll(); offScroll = null; }
  matches = [];
  idx = -1;
  query = "";
  input.value = "";
  render();
}
