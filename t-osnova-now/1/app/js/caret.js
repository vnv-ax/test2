// — Плавная каретка. Системный штрих не умеет двигаться: он перескакивает.
// Здесь рисуется свой — он догоняет настоящую позицию курсора за 90 мс и
// гаснет, пока идёт выделение. Настоящая каретка скрыта в CSS
// (caret-color: transparent), поэтому видна только одна.

const editors = new Set();

let caret = null;
let raf = 0;
let blinkRaf = 0;
let snapUntil = 0;
let lastX = -1;
let lastY = -1;
let lastH = -1;
let started = false;
let snapTimer = 0;
let scrollQuiet = 0;
let caretScroller = null;     // скроллер редактора, где сейчас каретка
let caretRect = null;         // его прямоугольник на экране — обрезка при скролле
const scrollTops = new Map(); // скроллер → последний scrollTop: дельта для сдвига

export function watchCaret(editor) {
  if (!editor || !editor.view) return;
  editors.add(editor);
  editor.on("transaction", () => queue());
  editor.on("focus", () => queue(true));
  editor.on("blur", () => queue(true));
}

export function initSmoothCaret() {
  if (started) return;
  started = true;

  caret = document.createElement("div");
  caret.className = "caret";
  caret.setAttribute("aria-hidden", "true");
  document.body.appendChild(caret);

  document.addEventListener("selectionchange", () => queue());
  window.addEventListener("resize", () => queue(true));
  // листы доехали или поменяли ширину — шторка листов просит перерисовать каретку
  window.addEventListener("caret:refresh", () => queue(true));
  window.addEventListener("blur", () => { if (caret) caret.classList.remove("on", "blink"); });
  window.addEventListener("focus", () => queue(true));
  // Скролл. Каретка едет вместе с текстом: на каждое событие она сдвигается
  // на дельту scrollTop — ни одного coordsAtPos, ни одного чтения раскладки
  // (мера на каждом кадре на большом листе — смерть). По-настоящему позиция
  // меряется один раз, когда прокрутка СТАЛА (120 мс тишины).
  document.querySelectorAll(".scroller").forEach(s => {
    scrollTops.set(s, s.scrollTop);
    s.addEventListener("scroll", () => shiftOnScroll(s), { passive: true });
  });
  // Пока тянут выделение, каретка не должна догонять — только стоять.
  document.addEventListener("pointerdown", () => { snapUntil = performance.now() + 600; }, true);

  queue(true);
}

function queue(snap) {
  if (snap) snapUntil = performance.now() + 140;
  if (!raf) raf = requestAnimationFrame(draw);
}

// Сдвиг каретки вслед за прокруткой — тот же ход, что у плашек поиска
// (find.js): одно свойство transform на кадр вместо измерений. Фаза мигания
// не трогается: штрих при прокрутке ведёт себя как буква, а не как курсор.
function shiftOnScroll(s) {
  const top = s.scrollTop;
  const dy = top - (scrollTops.get(s) || 0);
  scrollTops.set(s, top);
  if (!dy) return;
  clearTimeout(scrollQuiet);
  scrollQuiet = setTimeout(() => queue(true), 120);
  // едет только каретка сфокусированного редактора в этом скроллере
  if (!caret || s !== caretScroller || lastY < 0) return;
  const y = lastY - dy;
  lastY = y;
  if (caretRect) {
    const h = lastH > 0 ? lastH : 16;
    if (y + h < caretRect.top + 1 || y > caretRect.bottom - 1) {
      caret.classList.remove("on");   // уехала за край листа; blink живёт дальше
      return;
    }
  }
  // .snap — без перехода: штрих прижат к тексту, как в системных редакторах
  caret.classList.add("snap", "on");
  caret.style.transform = `translate3d(${lastX}px, ${y}px, 0)`;
}

function focusedEditor() {
  for (const ed of editors) {
    if (ed.view && ed.view.hasFocus()) return ed;
  }
  return null;
}

function hide() {
  lastX = lastY = -1;
  lastH = -1;
  if (blinkRaf) { cancelAnimationFrame(blinkRaf); blinkRaf = 0; }
  caret.classList.remove("on", "blink");
}

function draw() {
  raf = 0;
  // Шторка или диалог накрыли лист: каретка за стеклом мигала бы сквозь лёд
  // и заставляла бы его пересчитываться на каждом мигании. Гаснет до закрытия.
  if (document.querySelector(".veil:not(.gone)")) return hide();
  // Листы едут или меняют ширину — своя каретка не рисуется: она догоняет
  // позицию с запаздыванием и тянулась бы за листом. Вернётся по событию resize,
  // которое шторка листов посылает, когда движение закончится.
  const app = document.getElementById("app");
  if (app && (app.classList.contains("moving") || app.classList.contains("resizing"))) return hide();
  const ed = focusedEditor();
  if (!ed) return hide();

  const view = ed.view;
  const sel = view.state.selection;
  if (!sel.empty) return hide();

  let box;
  try { box = view.coordsAtPos(sel.head); } catch { return hide(); }
  if (!box) return hide();

  const host = view.dom.closest(".scroller");
  caretScroller = host;
  caretRect = host ? host.getBoundingClientRect() : null;
  if (host) {
    const r = caretRect;
    if (box.bottom < r.top + 1 || box.top > r.bottom - 1) return hide();
  }
  if (box.bottom < 1 || box.top > window.innerHeight - 1) return hide();

  const x = Math.round(box.left);
  const y = Math.round(box.top);
  const h = Math.max(10, Math.round(box.bottom - box.top));

  // Высота — только когда она действительно изменилась (другая строка, заголовок).
  // height — раскладочное свойство: писать его каждый кадр прокрутки — значит
  // заставлять браузер заново раскладывать весь лист.
  if (h !== lastH) {
    lastH = h;
    caret.style.height = h + "px";
  }
  caret.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  const now = performance.now();
  const snapping = now < snapUntil;
  caret.classList.toggle("snap", snapping);
  if (snapping && !snapTimer) {
    snapTimer = setTimeout(() => { snapTimer = 0; queue(); }, snapUntil - now + 30);
  }
  caret.classList.add("on");

  // Мигание начинается заново только при реальном сдвиге: пока печатают,
  // штрих сплошной. Перезапуск — без чтения offsetWidth: оно заставляет
  // браузер пересчитывать раскладку всего листа на каждом кадре.
  if (x !== lastX || y !== lastY) {
    lastX = x;
    lastY = y;
    caret.classList.remove("blink");
    caret.style.animation = "none";
    if (!blinkRaf) blinkRaf = requestAnimationFrame(() => {
      blinkRaf = 0;
      caret.style.animation = "";
      if (caret.classList.contains("on")) caret.classList.add("blink");
    });
  }
}
