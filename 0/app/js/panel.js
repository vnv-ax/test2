// ————————————————————————————————————————————————
// panel.js — второй лист «План и тезисы».
// Это такой же лист, как основной: тот же редактор, та же бумага,
// ровно половина экрана. Открывается по желанию, хранится отдельно.
// ————————————————————————————————————————————————

import { lsGet, lsSet, warnOnce } from "./common.js";
import { kvLoad, keepUnreadable, kvSet } from "./storage.js";
import { ctx } from "./ctx.js";
import { getSetting, onSettingChange } from "./settings.js";
import { buildExtensions, hotkeys, typographyProps, SCROLL_PROPS, endlessSheet } from "./schema.js";
import { watchCaret } from "./caret.js";
import { isHeavy, coverOn, coverOff, painted, warmCover, COVER_PROPS } from "./cover.js";
import { softScroll } from "./scroll.js";
import { mdPaste } from "./md.paste.js";

const $ = id => document.getElementById(id);
const PLAN_KEY = "t-plan-v2";

const appEl = $("app"), paneEl = $("panePlan"), mount = $("planEditor"), scroller = $("planScroll");
let saveTimer = 0, loaded = false;


// ————— Открытие/закрытие: к основному листу справа приставляется второй —————
// При переключении основной лист съезжает и растягивается в то место и размер,
// что заданы для этого режима, а второй лист выезжает из-за правого края
// экрана и уезжает обратно. Скорость у них одна, в конце — лёгкое торможение.
// Скорость выезда/заезда второго листа — та же, что у шторок «Архив» и «Ещё»:
// открытие .85s, закрытие .55s, одно пружинное торможение в конце.
const paneMain = $("paneMain"), MOVE_MS = 850, MOVE_OUT_MS = 550, MOTION = "cubic-bezier(.22,.8,.24,1)";
let planAnim = null, moving = false;

function moveMain(change, open) {
  const from = paneMain.getBoundingClientRect();
  change();
  const to = paneMain.getBoundingClientRect();
  const left = Math.abs(from.left - to.left) + Math.abs(from.width - to.width);
  if (left < 1) return null;
  return paneMain.animate(
    [{ left: from.left + "px", width: from.width + "px" }, { left: to.left + "px", width: to.width + "px" }],
    { duration: open ? MOVE_MS : MOVE_OUT_MS, easing: MOTION });
}

// второй лист уезжает за экран на столько, чтобы его левый край ушёл за правый край окна
function movePlan(out) {
  const slide = "translateX(" + (window.innerWidth - paneEl.offsetLeft) + "px)";
  return paneEl.animate(out ? [{ transform: "none" }, { transform: slide }] : [{ transform: slide }, { transform: "none" }],
    { duration: out ? MOVE_OUT_MS : MOVE_MS, easing: MOTION, fill: "forwards" });
}

// Кнопка молчит, пока листы едут: дождаться — потом нажимать снова.
async function toggleLayout(open) {
  const btn = $("btnPlan"), sheet = $("sheetMain");
  moving = true;
  btn.disabled = true;
  // большой текст при смене ширины переносится весь — лист на время накрывается полосами
  const cover = wide.matches && isHeavy(ctx.main);
  if (cover) { coverOn(sheet); await painted(); }
  btn.setAttribute("aria-pressed", open ? "true" : "false");
  if (open) appEl.classList.add("split");
  paneEl.inert = !open;
  // каретка не едет вместе с листом: на время движения она не рисуется
  appEl.classList.add("moving");
  const done = () => {
    moving = false;
    btn.disabled = false;
    appEl.classList.remove("moving");
    window.dispatchEvent(new Event("caret:refresh"));   // каретка возвращается на место
  };
  const anims = [moveMain(layout, open)];
  if (wide.matches) {
    planAnim = movePlan(!open);
    anims.push(planAnim);
  }
  const rest = anims.filter(Boolean);
  if (!rest.length) { done(); if (cover) coverOff(sheet); return; }
  // закончим, когда доедет последний — и даже если анимацию отменили извне
  Promise.allSettled(rest.map(a => a.finished)).then(() => { done(); if (cover) coverOff(sheet); });
  // при закрытии второй лист остаётся видимым, пока не уедет за экран
  if (wide.matches && !open) planAnim.onfinish = () => { appEl.classList.remove("split"); planAnim.cancel(); };
  else if (!wide.matches) appEl.classList.remove("split");
}

export function openPlan() {
  if (ctx.planOpen || moving) return;
  ctx.planOpen = true;
  toggleLayout(true);
  lsSet("t-panel-open", "1");
  // фокус не переносится: каретка остаётся в левом листе
  window.dispatchEvent(new Event("plan:toggle"));
}
export function closePlan() {
  if (!ctx.planOpen || moving) return;
  ctx.planOpen = false;
  toggleLayout(false);
  lsSet("t-panel-open", "0");
  if (ctx.last === "plan") ctx.last = "main";
  window.dispatchEvent(new Event("plan:toggle"));
}
export function togglePlan() { ctx.planOpen ? closePlan() : openPlan(); }

// ————— Ширина и положение листов —————
// Лист остаётся листом на столе. У одиночного и двойного режима своё
// запомненное расположение: одиночный — основной лист, двойной — оба.
// По умолчанию одиночный лист по центру обычного размера, двойной — пополам.
// Одиночный: { w, x } — ширина и левый край от края окна. Двойной: { w } —
// ширина основного листа: он всегда прижат к левому краю стола, второй лист
// всегда прижат к нему и занимает всё до правого края.
const W_KEY = "t-sheet", MIN_W = 320;
const wide = matchMedia("(min-width: 861px)");
const state = { s: null, d: null };   // null — по умолчанию
let wTimer = 0;

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
// отступ стола меряем невидимой меркой: у самих листов полей нет (их место занимает запас тени)
const gutPx = () => $("gutProbe").offsetWidth;
const seamPx = () => parseFloat(getComputedStyle(appEl).getPropertyValue("--seam")) * rem();
// в двойном режиме листы стоят у краёв экрана в упор, но так, чтобы край бумаги был виден
const edgePx = () => parseFloat(getComputedStyle(appEl).getPropertyValue("--edge")) || 0;
const baseW = () => parseFloat(getComputedStyle(appEl).getPropertyValue("--sheet-max")) * rem();
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

function singleDefault() {
  const w = Math.min(baseW(), window.innerWidth - 2 * gutPx());
  return { w, x: (window.innerWidth - w) / 2 };
}
// формат А4: одиночный лист шириной 210 мм по центру стола; на узком окне — сколько влезает
function a4Single() {
  const G = gutPx(), W = window.innerWidth;
  const w = Math.min(Math.max(210 / 25.4 * 96, Math.min(MIN_W, W - 2 * G)), W - 2 * G);
  return { w, x: (W - w) / 2 };
}
function dualWidth(w) {
  const W = window.innerWidth, free = W - 2 * edgePx() - seamPx();
  return clamp(w ?? free / 2, Math.min(MIN_W, free / 2), free - MIN_W);
}
function fitSingle(s) {
  const G = gutPx(), W = window.innerWidth, d = singleDefault();
  const w = clamp(s?.w ?? d.w, Math.min(MIN_W, W - 2 * G), W - 2 * G);
  return { w, x: clamp(s?.x ?? d.x, G, W - G - w) };
}
function put(prefix, s) {
  appEl.style.setProperty(prefix + "-x", Math.round(s.x) + "px");
  appEl.style.setProperty(prefix + "-w", Math.round(s.w) + "px");
}
function layout() {
  if (!wide.matches) return;
  if (ctx.planOpen) {
    const w = state.d ? (state.d.w = dualWidth(state.d.w)) : dualWidth(null);
    put("--m", { x: edgePx(), w });
    put("--p", { x: edgePx() + w + seamPx(), w: window.innerWidth - 2 * edgePx() - w - seamPx() });
  } else if (getSetting("a4")) {
    put("--m", a4Single());
  } else {
    put("--m", state.s ? (state.s = fitSingle(state.s)) : singleDefault());
  }
}
// смена формата А4: лист переезжает плавно, как при открытии второго
function relayoutAnimated() {
  if (!wide.matches || ctx.planOpen) { queueLayout(); return; }
  const from = paneMain.getBoundingClientRect();
  layout();
  const to = paneMain.getBoundingClientRect();
  if (Math.abs(from.left - to.left) + Math.abs(from.width - to.width) < 1) return;
  paneMain.animate(
    [{ left: from.left + "px", width: from.width + "px" }, { left: to.left + "px", width: to.width + "px" }],
    { duration: MOVE_MS, easing: MOTION });
}
onSettingChange(name => { if (name === "a4") relayoutAnimated(); });
// Прежде чем двигать лист, его текущее расположение становится явным.
function materialise() {
  if (ctx.planOpen) { if (!state.d) state.d = { w: dualWidth(null) }; }
  else state.s = fitSingle(state.s);
}
function remember() {
  clearTimeout(wTimer);
  wTimer = setTimeout(() => lsSet(W_KEY, JSON.stringify({ s: state.s, d: state.d })), 400);
}

// ————— Тянуть край —————
// Листы, чей текст велик: его перенос строк тяжёлый, он и накрывается полосами.
function heavySheets() {
  const out = [];
  if (isHeavy(ctx.main)) out.push($("sheetMain"));
  if (ctx.planOpen && isHeavy(ctx.plan)) out.push($("sheetPlan"));
  return out;
}

const G = () => gutPx();
const singleW = d => { const s = state.s; s.w = clamp(s.w + d, MIN_W, window.innerWidth - 2 * G()); };
const singleX = d => { const s = state.s; s.x = clamp(s.x + d, G(), window.innerWidth - G() - s.w); };
const mainW = d => { state.d.w = dualWidth(state.d.w + d); };

// Мышь и стрелки (шаг 16px, с Shift — 80px) двигают край на d пикселей.
function drag(el, change) {
  const step = d => { materialise(); change(d); layout(); };
  el.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    appEl.classList.add("resizing");
    const covered = el === $("gripR") ? heavySheets() : [];
    covered.forEach(coverOn);
    let lastX = e.clientX;
    const move = ev => { step(ev.clientX - lastX); lastX = ev.clientX; };
    const end = () => {
      appEl.classList.remove("resizing");
      covered.forEach(coverOff);
      window.dispatchEvent(new Event("caret:refresh"));   // каретка возвращается на место
      remember();
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  });
  el.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    step((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 80 : 16));
    remember();
  });
}
drag($("gripR"), d => ctx.planOpen ? mainW(d) : singleW(d));
drag($("gripL"), d => ctx.planOpen ? null : singleX(d));

// Колесо над столом между листами крутит ближайший лист: сами панели
// кликов не ловят, событие попадает прямо на стол.
$("workspace").addEventListener("wheel", e => {
  if (e.target !== $("workspace")) return;
  let target = $("editorScroll");
  if (ctx.planOpen && state.d && e.clientX > edgePx() + state.d.w + seamPx() / 2) target = scroller;
  target.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
}, { passive: true });

let raf = 0;
const queueLayout = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; layout(); }); };
let resizeTimer = 0;
window.addEventListener("resize", () => {
  // при смене размера окна переношутся строки обоих листов — на это время они накрываются
  appEl.classList.add("resizing");
  if (wide.matches) heavySheets().forEach(coverOn);
  queueLayout();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { appEl.classList.remove("resizing"); heavySheets().forEach(coverOff); window.dispatchEvent(new Event("caret:refresh")); }, 350);
}, { passive: true });
wide.addEventListener("change", queueLayout);

try {
  const raw = String(lsGet(W_KEY) || "");
  const j = JSON.parse(raw);
  if (j.s) state.s = j.s;
  if (j.d?.w) state.d = { w: j.d.w };
} catch {}
layout();

// ————— Сохранение —————
// Возвращает истину, только когда план действительно записан.
function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushPlan, 600);
}
export function flushPlan() {
  clearTimeout(saveTimer);
  if (!ctx.plan || !loaded) return Promise.resolve(true);
  // только JSON текста — как черновик
  return kvSet(PLAN_KEY, JSON.stringify({ json: ctx.plan.getJSON() }), "план").then(() => true, () => false);
}

// План читается параллельно черновику: запись в него — только после чтения.
let readyResolve = null;
const ready = new Promise(resolve => { readyResolve = resolve; });

// Второй лист прочитан и разложен: экран загрузки ждёт этого, чтобы после
// экрана уже ничего не досчитывалось.
let settledResolve = null;
const settled = new Promise(resolve => { settledResolve = resolve; });
export const planSettled = () => (ctx.plan ? settled : Promise.resolve());

export function planJson() { return ctx.plan ? ctx.plan.getJSON() : null; }

// План листа из архива встаёт на правый лист и сразу записывается.
export async function setPlanJson(json) {
  if (!ctx.plan) return false;
  await ready;
  ctx.plan.commands.setContent(json || { type: "doc", content: [{ type: "paragraph" }] }, { emitUpdate: true, errorOnInvalidContent: false });
  return flushPlan();
}

// Прогрев — в два приёма.
//
// До ввода пароля (warmEarly): пока на экране замок, всё, что не зависит
// от текста, рисуется один раз заранее — бумага второго листа на его рабочем
// месте, слой для движения, полосы-заглушка с их текстурой, шрифты. Сам текст
// до пароля прочесть нельзя: он зашифрован ключом от пароля.
//
// После пароля (warmText), пока окно ещё проявляется из-под замка: текст
// обоих листов один раз раскладывается по-новой ширине и второй лист впервые
// рисуется с текстом. Человек этого не видит: лист и полосы на несколько
// кадров прозрачны на 1 %, а окно в это время размыто.
function placePlan() {
  const w = dualWidth(null);
  put("--p", { x: edgePx() + w + seamPx(), w: window.innerWidth - 2 * edgePx() - w - seamPx() });
}

async function warmEarly() {
  if (!wide.matches) return;
  try {
    // 1. второй лист на своём рабочем месте
    placePlan();
    paneEl.getBoundingClientRect();

    // 2. полосы-заглушка создаются на обоих листах
    await Promise.all([warmCover($("sheetMain")), warmCover($("sheetPlan"))]);

    // 3. текстура полос и шрифты один раз рисуются невидимой пробой поверх замка:
    //    само приложение скрыто, так что по-другому их до пароля не нарисовать
    const probe = document.createElement("div");
    probe.className = "warm-probe cover";
    probe.setAttribute("aria-hidden", "true");
    probe.innerHTML = "<i style=\"position:static;display:block;width:40px;height:10px\"></i><span>Съешь же ещё этих мягких французских булок, да выпей чаю. 0123456789 «Ёё»—…</span><b>Съешь же ещё этих мягких французских булок</b><em>Съешь же ещё этих мягких французских булок</em>";
    document.body.appendChild(probe);
    await painted();
    probe.remove();

    // 4. меню «Ещё» и его анимации — тоже до пароля, за спинером
    if (window.__tetrWarmMenu) await window.__tetrWarmMenu();
  } catch {}
}

async function warmText() {
  if (!wide.matches) return;
  try {
    // 1. второй лист с текстом: разбирается и один раз рисуется
    placePlan();
    appEl.classList.add("warming");
    paneEl.getBoundingClientRect();
    paneEl.querySelector(".ProseMirror")?.getBoundingClientRect();
    await painted();

    // 2. основной лист в двойной ширине: текст один раз переносится по-новому.
    //    Без пауз между установкой и возвратом — в кадр это не попадает.
    const mx = appEl.style.getPropertyValue("--m-x"), mw = appEl.style.getPropertyValue("--m-w");
    put("--m", { x: edgePx(), w: dualWidth(null) });
    paneMain.getBoundingClientRect();
    paneMain.querySelector(".ProseMirror")?.getBoundingClientRect();
    appEl.style.setProperty("--m-x", mx);
    appEl.style.setProperty("--m-w", mw);
    appEl.classList.remove("warming");
  } catch {
    appEl.classList.remove("warming");
    layout();
  }
}

// ————— Создание редактора —————
export function initPlan() {
  if (!window.TipTapLib) return null;
  const { Editor } = window.TipTapLib;
  const editor = new Editor({
    element: mount,
    extensions: buildExtensions("Дополнительно", [hotkeys()]),
    editorProps: { ...typographyProps(), ...SCROLL_PROPS, ...COVER_PROPS, handlePaste: (view, event, slice) => mdPaste(editor, view, event, slice, COVER_PROPS.handlePaste), attributes: { spellcheck: "false" } },
    content: ""
  });
  ctx.plan = editor;
  try { window.TPlan = editor; } catch {}
  watchCaret(editor);
  softScroll(scroller);
  editor.on("update", () => { if (loaded) queueSave(); });
  editor.on("focus", () => { ctx.last = "plan"; });

  endlessSheet(scroller, $("sheetPlan"));

  // клик по пустой бумаге вокруг текста — курсор в конец
  $("sheetPlan").addEventListener("pointerdown", e => {
    if (e.target.closest(".ProseMirror, .sheet-grip")) return;
    e.preventDefault();
    editor.commands.focus("end");
  });

  (async () => {
    // план расшифровывается после основного листа — под тем же экраном загрузки
    if (document.getElementById("lock") && !window.__tetrDraftReady) {
      await new Promise(r => window.addEventListener("tetr:draft-ready", r, { once: true }));
    }
    try {
      const res = await kvLoad(PLAN_KEY);
      if (res.unreadable) await keepUnreadable(PLAN_KEY, "План");
      else if (res.value !== null) {
        const d = JSON.parse(res.value);
        const content = d.json || "";
        if (content) editor.commands.setContent(content, { emitUpdate: false, errorOnInvalidContent: false });
      }
      loaded = true;
      readyResolve();
      window.dispatchEvent(new Event("plan:loaded"));
      // текст прочитан — второй лист сразу раскладывается и впервые рисуется
      // (пока идёт прогрев, это под экраном загрузки)
      if (wide.matches) await warmText();
    } catch (err) {
      warnOnce("plan", "План не восстановился:", err);
      await keepUnreadable(PLAN_KEY, "План");
      loaded = true;
      readyResolve();
      window.dispatchEvent(new Event("plan:loaded"));
    } finally {
      settledResolve && settledResolve();
    }
  })();

  // Всё, что не зависит от текста, греется под спинером, ещё до пароля.
  // boot.js вызывает эту функцию и снимает спинер только после её окончания.
  window.__tetrWarmRun = () => {
    if (!window.__tetrWarmPromise) window.__tetrWarmPromise = Promise.resolve(warmEarly());
    return window.__tetrWarmPromise;
  };
  window.addEventListener("tetr:revealed", () => { window.__tetrWarmRun(); }, { once: true });

  // Второй лист при запуске всегда закрыт: помнятся только ширина и положение основного.
  return editor;
}
