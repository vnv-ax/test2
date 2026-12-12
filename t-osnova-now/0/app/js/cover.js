// ————————————————————————————————————————————————
// cover.js — заглушка «цензурные полосы».
// Когда с большим текстом делают тяжёлую работу (вставляют ещё две тысячи
// знаков, меняют ширину листа — и все строки переносятся заново), лист
// накрывается чёрными полосами, как в рассекреченном документе. Под полосами
// текст не рисуется вовсе, поэтому работа идёт быстро; когда она сделана,
// текст рисуется под полосами, и они тают.
//
// На листе полосы ложатся на глаз, строка за строкой, начиная от первого
// текста, а не от края бумаги: измерять настоящий текст дорого. По настоящим
// строкам они ложатся только на экране F10.
// ————————————————————————————————————————————————

const COVER_LIMIT = 2000;

// большой ли текст в редакторе: с ним смена ширины листа уже тяжёлая.
// nodeSize вместо textContent: длина строки на большом листе собирается
// целиком, а nodeSize — готовое число.
export const isHeavy = editor => !!editor && editor.state.doc.nodeSize > COVER_LIMIT + 600;

export const painted = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

const covers = new Map();
const BAR = .74;   // доля высоты строки, которую занимает полоса

// ————— Экран F10: полосы по настоящим строкам текста —————

// Строки текста редактора — по прямоугольникам самого текста. Куски одной
// строки (разные начертания, пометки) склеиваются в одну полосу.
function textLines(editor) {
  const lines = [], range = document.createRange();
  for (const block of editor.querySelectorAll("p, h2, h3")) {
    if (block.closest(".ProseMirror") !== editor) continue;
    range.selectNodeContents(block);
    let last = null;
    for (const r of range.getClientRects()) {
      if (r.width < 2 || r.height < 1) continue;
      if (last && Math.abs(r.top - last.top) < r.height * .5) {
        last.right = Math.max(last.right, r.right);
        last.left = Math.min(last.left, r.left);
      } else lines.push(last = { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height });
    }
  }
  return lines;
}

// Полоса занимает share высоты строки; dx/dy — сдвиг в координаты слоя полос.
function bars(lines, dx, dy, share = BAR) {
  return lines.map(l => {
    const h = Math.max(3, Math.round(l.height * share)), left = Math.round(l.left + dx), width = Math.round(l.right - l.left);
    return `<i style="left:${left}px;top:${Math.round(l.top + dy + (l.height - h) / 2)}px;width:${width}px;height:${h}px;--t:${((left * 7 + width) % 100) / 100}"></i>`;
  }).join("");
}

const visibleIn = (lines, top, bottom) => lines.filter(l => l.bottom > top && l.top < bottom);

// ————— Заглушка на листе —————

function coverFor(sheet) {
  let c = covers.get(sheet);
  if (c) return c;
  c = { el: document.createElement("div"), depth: 0, token: 0, minh: undefined };
  c.el.className = "cover";
  c.el.setAttribute("aria-hidden", "true");
  sheet.appendChild(c.el);
  covers.set(sheet, c);
  return c;
}

function build(sheet, scroller, c) {
  const editor = sheet.querySelector(".ProseMirror");
  if (!editor) return;
  const style = getComputedStyle(sheet);
  const sheetRect = sheet.getBoundingClientRect(), viewRect = scroller.getBoundingClientRect();
  // полосы начинаются там, где начинается текст, а не от верхнего края бумаги
  const top = Math.max(viewRect.top, sheetRect.top + editor.offsetTop) + 10;
  const bottom = Math.max(top, Math.min(sheetRect.bottom, viewRect.bottom));
  const fontSize = parseFloat(getComputedStyle(editor).fontSize) || 18;
  const lineHeight = parseFloat(getComputedStyle(editor.querySelector("p") || editor).lineHeight) || fontSize * 1.75;
  Object.assign(c.el.style, { left: style.paddingLeft, right: style.paddingRight, top: top - sheetRect.top + "px", height: bottom - top + "px" });

  let seed = 11;
  const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  const bar = Math.round(lineHeight * .62);
  let html = "", y = 0, n = 0;
  while (y + lineHeight <= bottom - top) {
    const lines = 3 + Math.floor(r() * 5);
    for (let k = 0; k < lines && y + lineHeight <= bottom - top; k++, y += lineHeight, n++) {
      const width = k === lines - 1 ? 32 + Math.floor(r() * 44) : 84 + Math.floor(r() * 16);
      html += `<i style="top:${Math.round(y + (lineHeight - bar) / 2)}px;height:${bar}px;width:${width}%;--t:${((n * 37) % 100) / 100}"></i>`;
    }
    y += lineHeight * .6;
  }
  c.el.innerHTML = html;
}

// Накрыть лист. Можно накладывать друг на друга — полосы уйдут, когда снимется последнее.
export function coverOn(sheet) {
  const c = coverFor(sheet);
  if (c.depth++ > 0) return;
  const scroller = sheet.parentElement;
  // высота листа держится, чтобы скрытый текст не дал ему сжаться и не уронил прокрутку
  const height = scroller.scrollHeight;
  if (c.minh === undefined) c.minh = sheet.style.minHeight || "";
  if ((parseFloat(sheet.style.minHeight) || 0) < height) sheet.style.minHeight = height + "px";
  build(sheet, scroller, c);
  sheet.classList.add("covered");
  c.el.classList.add("on");
}

// Прогрев: полосы создаются и один раз рисуются на листе заранее (текстура
// декодируется), чтобы потом встать без запинки.
export async function warmCover(sheet) {
  const c = coverFor(sheet);
  build(sheet, sheet.parentElement, c);
  c.el.classList.add("warm");
  await painted();
  c.el.classList.remove("warm");
}

export function coverOff(sheet) {
  const c = covers.get(sheet);
  if (!c || !c.depth) return;
  if (--c.depth) return;
  const token = ++c.token;
  sheet.classList.remove("covered");
  // высота листа снова конечна: вернуть то, что было до закрепления
  if (c.minh !== undefined) { sheet.style.minHeight = c.minh; c.minh = undefined; }
  // текст рисуется под полосами — и только потом они тают
  painted().then(() => { if (c.token === token) c.el.classList.remove("on"); });
}

// ————— F10: экран под полосами —————
// Пошёл от компьютера — нажал F10: весь экран, текст и все меню, закрывается
// теми же полосами, ввод блокируется. Повторное F10 всё снимает.
let shield = null, shieldRaf = 0;

function drawShield() {
  if (!shield) return;
  let html = "";
  for (const editor of document.querySelectorAll(".ProseMirror")) {
    const scroller = editor.closest(".scroller");
    if (!scroller || editor.closest("[inert]")) continue;
    const vr = scroller.getBoundingClientRect();
    if (vr.width > 2) html += bars(visibleIn(textLines(editor), vr.top, vr.bottom), 0, 0);
  }
  // каждая видимая кнопка ленты и открытых шторок — короткая полоса на её месте
  for (const button of document.querySelectorAll("#app button")) {
    const r = button.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    html += bars([{ top: r.top + r.height * .3, bottom: r.top + r.height * .7, left: r.left + r.width * .08, right: r.left + r.width * .92, height: r.height * .4 }], 0, 0, 1);
  }
  shield.innerHTML = html;
}

function shieldResize() {
  cancelAnimationFrame(shieldRaf);
  shieldRaf = requestAnimationFrame(drawShield);
}

function shieldOn() {
  shield = document.createElement("div");
  shield.id = "shield";
  shield.className = "cover shield";
  shield.setAttribute("aria-hidden", "true");
  document.body.appendChild(shield);
  drawShield();
  shield.classList.add("on");
  // всё приложение глухо и немо: ни кликов, ни ввода с клавиатуры
  document.getElementById("app").inert = true;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  window.addEventListener("resize", shieldResize);
}
function shieldOff() {
  if (!shield) return;
  window.removeEventListener("resize", shieldResize);
  document.getElementById("app").inert = false;
  const s = shield;
  shield = null;
  s.classList.remove("on");
  setTimeout(() => s.remove(), 300);
}

export function initShield() {
  window.addEventListener("keydown", e => {
    if (e.key !== "F10" || document.getElementById("lock")) return;
    e.preventDefault();
    if (shield) shieldOff(); else shieldOn();
  });
}

// Вставка большого фрагмента: сначала полосы, потом текст.
export const COVER_PROPS = {
  handlePaste(view, event, slice) {
    const text = event.clipboardData?.getData("text/plain") || "";
    if (text.length <= COVER_LIMIT) return false;
    const sheet = view.dom.closest(".sheet");
    if (!sheet) return false;
    event.preventDefault();
    coverOn(sheet);
    painted().then(() => {
      view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
      coverOff(sheet);
    });
    return true;
  }
};
