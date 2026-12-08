// ————————————————————————————————————————————————
// loadgate.js — второй экран загрузки: после пароля, для больших текстов.
// Пока большой черновик читается, расшифровывается и прогревается целиком
// (разбор листа, пометки, закладки, план, орфография), на экране крутится
// тонкое кольцо. Никаких надписей и подмен: экран уходит один раз — когда
// за ним уже ничего не считается и не тормозит.
// ————————————————————————————————————————————————

const EXIT_MS = 520;     // растворение
const MIN_MS = 260;      // меньше этого не показываем: иначе мелькание

let el = null;
let shownAt = 0;
let watchdog = 0;
// Страховка: что бы ни случилось, экран не держится дольше этого.
const WATCHDOG_MS = 25000;

const wait = ms => new Promise(r => setTimeout(r, ms));
const now = () => (window.performance && performance.now ? performance.now() : Date.now());
// Кадр-два, но с пределом: в свернутом окне requestAnimationFrame может не прийти
const painted = () => Promise.race([
  new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))),
  wait(400)
]);

function ensure() {
  if (el) return;
  el = document.createElement("div");
  el.className = "load2";
  el.setAttribute("role", "status");
  el.setAttribute("aria-label", "Загрузка текста");
  el.innerHTML = '<div class="load2-spin" aria-hidden="true"></div>';
  document.body.appendChild(el);
}

export function load2Active() { return !!el; }

// Показать и дать кадру нарисоваться: работа начинается уже за экраном.
export async function load2Show() {
  if (el) return;
  ensure();
  void el.offsetWidth;
  el.classList.add("on");
  shownAt = now();
  clearTimeout(watchdog);
  watchdog = setTimeout(() => { load2Done(); }, WATCHDOG_MS);
  await painted();
}

// Экран снимается, когда за ним всё готово; кольцо доживает минимум.
export async function load2Done() {
  clearTimeout(watchdog);
  if (!el) return;
  const left = MIN_MS - (now() - shownAt);
  if (left > 0) await wait(left);
  el.classList.remove("on");
  await wait(EXIT_MS);
  el.remove();
  el = null;
}

// Сорвать экран при ошибке — не оставлять человека за ним
export async function load2Abort() {
  clearTimeout(watchdog);
  if (!el) return;
  el.classList.remove("on");
  await wait(300);
  el.remove();
  el = null;
}
