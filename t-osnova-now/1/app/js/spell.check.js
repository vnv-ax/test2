// ————————————————————————————————————————————————
// spell.check.js — орфография, как в старой версии: ошибочные слова не
// подчёркиваются, а светятся более бледным начертанием. Это пометка
// редактора (spellErr): в файлы и черновик она не попадает (cleanJson),
// в историю отмены не входит.
// Правки не заставляют проверять всё заново:
//   • словарь лежит в воркере и держит кэш — у него спрашиваются только слова,
//     которых ещё не было;
//   • слова каждого абзаца разбираются один раз, пока абзац не изменился;
//   • перекрашивается только то, что изменилось: старые пометки сдвигаются
//     вслед за правкой, снимаются и ставятся по одной, а не весь текст сразу.
// Правый клик по слову — варианты замены, «Не выделять» (бледный цвет уходит
// до перезапуска приложения, в словарь не пишет) и «Добавить в словарь»
// (слово остаётся верным навсегда — пополнение nspell).
// ————————————————————————————————————————————————

import { lsGet, lsSet, warnOnce } from "./common.js";
import { getSetting, onSettingChange } from "./settings.js";

const WORD_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const ACCEPT_KEY = "cabinet-spell-ok";    // прошлые «не выделять» — только читаем
const ADD_KEY = "cabinet-spell-add";     // свои слова в словаре
const BATCH = 600;
// С какого объёма лист не раскрашивается вовсе: пометка на каждое слово
// раздувает DOM десятками тысяч элементов, и лист перестаёт прокручиваться.
const PAINT_LIMIT = 120000;
let paintSkipped = false;

// Пометка орфографии не пишется ни в черновик, ни в архив, ни в экспорт.
export function cleanJson(json) {
  const walk = n => {
    if (n.marks) n.marks = n.marks.filter(m => m.type !== "spellErr");
    if (Array.isArray(n.content)) n.content.forEach(walk);
    return n;
  };
  return walk(json);
}

// Слова кириллицей от двух букв: латиница и цифры словарём не трогаются.
// Абзацы в редакторе неизменны: пока абзац не отредактирован, это тот же самый
// объект — и его слова не разбираются заново.
const blockWords = new WeakMap();
function wordsOf(node) {
  let words = blockWords.get(node);
  if (words) return words;
  words = [];
  const text = node.textContent;
  WORD_RE.lastIndex = 0;
  let m;
  while ((m = WORD_RE.exec(text))) {
    const w = m[0];
    if (w.length < 2 || !/[а-яёА-ЯЁ]/.test(w)) continue;
    words.push({ w, lw: w.toLowerCase(), offset: m.index });
  }
  blockWords.set(node, words);
  return words;
}

// Обход всех слов листа без сборки общего списка: на большом тексте это
// миллион объектов на каждую паузу в печати — по одному слову за раз дешевле.
function eachWord(doc, visit) {
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    for (const x of wordsOf(node)) visit(x.w, x.lw, pos + 1 + x.offset);
  });
}

// Слово, на котором стоит курсор, — из того же кэша абзацев.
function wordAt(doc, pos) {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (!node.isTextblock) continue;
    const start = $pos.start(d);
    for (const x of wordsOf(node)) {
      const from = start + x.offset, to = from + x.w.length;
      if (pos >= from && pos <= to) return { w: x.w, lw: x.lw, from, to };
    }
    return null;
  }
  return null;
}

export function initSpell(editor) {
  let accepted = new Set();
  try { accepted = new Set(JSON.parse(lsGet(ACCEPT_KEY) || "[]")); } catch {}
  let added = new Set();
  try { added = new Set(JSON.parse(lsGet(ADD_KEY) || "[]")); } catch {}
  const known = new Map();     // слово → ошибка? (проверено раньше)
  let ranges = [];             // диапазоны, помеченные сейчас
  let maps = [];               // как сдвигался текст с прошлой покраски
  let applying = false;
  let timer = 0, generation = 0;
  // Первый проход — последняя тяжёлая работа после пароля: экран загрузки
  // ждёт его, чтобы человек не видел, как лист расцвечивается на глазах.
  let firstResolve = null;
  const firstDone = new Promise(r => { firstResolve = r; });
  const firstSettle = () => { if (firstResolve) { const r = firstResolve; firstResolve = null; r(); } };

  // ————— воркер со словарём —————
  let worker = null, ready = false, reqSeq = 0;
  const pending = new Map();
  const settle = () => { for (const p of pending.values()) p(null); pending.clear(); };
  const ask = msg => new Promise(resolve => {
    if (!worker || !ready) return resolve(null);
    const id = ++reqSeq;
    pending.set(id, resolve);
    worker.postMessage({ ...msg, id });
  });
  try {
    worker = new Worker(new URL("./spell.worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", e => {
      const m = e.data || {};
      if (m.cmd === "ready") { ready = true; recheck(); return; }
      if (m.cmd === "fail") { settle(); firstSettle(); warnOnce("spell", "Словарь не загрузился:", m.error); return; }
      const p = pending.get(m.id);
      if (p) { pending.delete(m.id); p(m); }
    });
    worker.addEventListener("error", err => { settle(); firstSettle(); warnOnce("spell-worker", "Воркер орфографии:", err); });
    // свои слова из прошлых запусков — в словарь сразу, иначе «Добавить
    // в словарь» сработало бы только до перезапуска
    worker.postMessage({ cmd: "load", add: [...added] });
  } catch (err) { settle(); firstSettle(); warnOnce("spell-init", "Воркер орфографии:", err); }

  // Правки текста запоминаются: старые пометки сдвигаются вслед за ними.
  editor.on("transaction", ({ transaction }) => {
    if (!applying && transaction.docChanged) maps.push(transaction.mapping);
  });

  // ————— покраска: только то, что изменилось —————
  function paint(next) {
    const type = editor.schema.marks.spellErr;
    if (!type) return;
    // стоящие пометки — в координатах уже нового текста
    let prev = ranges;
    for (const m of maps) prev = prev.map(r => ({ from: m.map(r.from, 1), to: m.map(r.to, -1) }));
    maps = [];
    prev = prev.filter(r => r.to > r.from);
    const key = r => r.from + ":" + r.to;
    const nextKeys = new Set(next.map(key)), prevKeys = new Set(prev.map(key));
    const tr = editor.state.tr;
    let touched = false;
    for (const r of prev) if (!nextKeys.has(key(r))) { tr.removeMark(r.from, r.to, type); touched = true; }
    for (const r of next) if (!prevKeys.has(key(r))) { tr.addMark(r.from, r.to, type.create()); touched = true; }
    ranges = next;
    if (!touched) return;
    tr.setMeta("addToHistory", false);
    applying = true;
    try { editor.view.dispatch(tr); } catch {} finally { applying = false; }
  }

  function clear() {
    clearTimeout(timer);
    generation++;
    firstSettle();
    if (!ranges.length) { maps = []; return; }
    paint([]);
  }

  // Лист перестал быть огромным (вставили кусок, удалили) — раскраска возвращается.
  editor.on("transaction", ({ transaction }) => {
    if (paintSkipped && editor.state.doc.nodeSize <= PAINT_LIMIT) {
      paintSkipped = false;
      schedule();
    }
  });

  async function recheck() {
    // словарь ещё не открылся — проверка начнётся, когда он будет готов:
    // иначе готовые слова запомнились бы как верные без проверки
    if (!ready) return;
    try {
      clearTimeout(timer);
      if (!getSetting("spell")) return clear();
      // огромный лист не раскрашивается: это десятки тысяч пометок в DOM
      if (editor.state.doc.nodeSize > PAINT_LIMIT) {
        if (!paintSkipped) {
          paintSkipped = true;
          warnOnce("spell-big", "Лист слишком велик для раскраски орфографии — она выключена на нём");
        }
        return firstSettle();
      }
      // слова, которых словарь ещё не видел — их и спрашиваем
      const fresh = new Set();
      eachWord(editor.state.doc, (w, lw) => {
        if (!known.has(lw) && !accepted.has(lw)) fresh.add(lw);
      });
      const g = ++generation;
      const list = [...fresh];
      for (let i = 0; i < list.length; i += BATCH) {
        const batch = list.slice(i, i + BATCH);
        const m = await ask({ cmd: "check", words: batch });
        if (g !== generation) return;
        const wrong = new Set((m && m.wrong) || []);
        for (const w of batch) known.set(w, wrong.has(w));
      }
      if (g !== generation) return;
      if (known.size > 20000) known.clear();
      // к этому моменту известны вердикты — остаётся собрать ошибочные слова
      const next = [];
      eachWord(editor.state.doc, (w, lw, from) => {
        if (!accepted.has(lw) && known.get(lw) === true) next.push({ from, to: from + w.length });
      });
      paint(next);
    } finally {
      firstSettle();
    }
  }

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(recheck, 700);
  };

  // ————— правый клик: варианты замены —————
  let pop = null, hitNow = null;
  function closePop() {
    if (!pop) return;
    pop.remove();
    pop = null;
    hitNow = null;
  }
  function openPop(x, y, hit, list) {
    closePop();
    pop = document.createElement("div");
    pop.className = "glass drop spell-pop";
    pop.setAttribute("role", "menu");
    const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    pop.innerHTML = list.map(s => `<button type="button" class="di" role="menuitem" data-suggest="${esc(s)}">${esc(s)}</button>`).join("") +
      `<div class="drop-sep"></div>` +
      `<button type="button" class="di" role="menuitem" data-ok>Не выделять</button>` +
      // «Добавить в словарь» предлагаем только когда словарь открыт: иначе
      // воркер не ответит, и слово не примут
      (ready ? `<button type="button" class="di" role="menuitem" data-add>Добавить в словарь</button>` : "");
    document.body.appendChild(pop);
    hitNow = hit;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px";
    pop.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
    pop.querySelector("button").focus();
  }
  editor.view.dom.addEventListener("contextmenu", async e => {
    if (!getSetting("spell")) return;
    closePop();
    let pos = null;
    try { pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY }); } catch {}
    if (pos == null) return;
    const hit = wordAt(editor.state.doc, pos.pos);
    if (!hit || !ranges.some(r => r.from === hit.from && r.to === hit.to)) return;
    e.preventDefault();
    const m = await ask({ cmd: "suggest", word: hit.w });
    if (!pop) openPop(e.clientX, e.clientY, hit, (m && m.list) || []);
  });
  document.addEventListener("pointerdown", e => { if (pop && !pop.contains(e.target)) closePop(); }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && pop) { e.stopPropagation(); closePop(); } }, true);
  document.addEventListener("click", async e => {
    if (!pop) return;
    const b = e.target.closest("button");
    if (!b || !pop.contains(b)) return;
    const hit = hitNow;
    closePop();
    if (!hit) return;
    // Внимание: data-ok без значения даёт dataset.ok === "" — это ложь,
    // и управление падало в ветку замены, стирая слово. Признак пункта
    // проверяем наличием, а не значением.
    if ("ok" in b.dataset) {
      // Не выделять: бледный цвет уходит сейчас, а до перезапуска приложения
      // слово не спрашиваем снова. Ни в словарь, ни в память не пишем.
      known.set(hit.lw, false);
      recheck();
      return;
    }
    if ("add" in b.dataset) {
      // Добавить в словарь: пополнение встроенное, в nspell. Не ответил
      // воркер — не запоминаем, иначе «добавлено» оказалось бы ложью.
      const m = await ask({ cmd: "add", word: hit.lw });
      if (!m) return;
      added.add(hit.lw);
      known.set(hit.lw, false);
      if (accepted.delete(hit.lw)) lsSet(ACCEPT_KEY, JSON.stringify([...accepted]));
      try { lsSet(ADD_KEY, JSON.stringify([...added])); } catch {}
      recheck();
      return;
    }
    editor.chain().focus().insertContentAt({ from: hit.from, to: hit.to }, b.dataset.suggest).run();
  });

  onSettingChange((k, v) => { if (k === "spell") { if (v) recheck(); else clear(); } });

  return {
    schedule,
    recheck,
    clear,
    firstPass: () => firstDone,
    applying: () => applying
  };
}
