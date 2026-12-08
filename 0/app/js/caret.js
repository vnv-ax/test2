// — Плавная каретка. Системный штрих не умеет двигаться: он перескакивает.
// Здесь рисуется свой — он догоняет настоящую позицию курсора за 90 мс и
// гаснет, пока идёт выделение. Настоящая каретка скрыта в CSS
// (caret-color: transparent), поэтому видна только одна.

const editors = new Set();

let caret = null;
let raf = 0;
let snapUntil = 0;
let lastX = -1;
let lastY = -1;
let started = false;
let snapTimer = 0;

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
  document.querySelectorAll(".scroller").forEach(s => {
    s.addEventListener("scroll", () => queue(true), { passive: true });
  });
  // Пока тянут выделение, каретка не должна догонять — только стоять.
  document.addEventListener("pointerdown", () => { snapUntil = performance.now() + 600; }, true);

  queue(true);
}

function queue(snap) {
  if (snap) snapUntil = performance.now() + 140;
  if (!raf) raf = requestAnimationFrame(draw);
}

function focusedEditor() {
  for (const ed of editors) {
    if (ed.view && ed.view.hasFocus()) return ed;
  }
  return null;
}

function hide() {
  lastX = lastY = -1;
  caret.classList.remove("on", "blink");
}

function draw() {
  raf = 0;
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
  if (host) {
    const r = host.getBoundingClientRect();
    if (box.bottom < r.top + 1 || box.top > r.bottom - 1) return hide();
  }
  if (box.bottom < 1 || box.top > window.innerHeight - 1) return hide();

  const x = Math.round(box.left);
  const y = Math.round(box.top);
  const h = Math.max(10, Math.round(box.bottom - box.top));

  caret.style.height = h + "px";
  caret.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  const now = performance.now();
  const snapping = now < snapUntil;
  caret.classList.toggle("snap", snapping);
  if (snapping && !snapTimer) {
    snapTimer = setTimeout(() => { snapTimer = 0; queue(); }, snapUntil - now + 30);
  }
  caret.classList.add("on");

  // Мигание начинается заново только при реальном сдвиге: пока печатают,
  // штрих сплошной, а во время прокрутки не перезапускается каждый кадр.
  if (x !== lastX || y !== lastY) {
    lastX = x;
    lastY = y;
    caret.classList.remove("blink");
    void caret.offsetWidth;
    caret.classList.add("blink");
  }
}
