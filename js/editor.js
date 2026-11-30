

import { toast, showTab, roomName, warnOnce, lsGet, lsSet } from "./common.js";
import { PRESETS } from "./presets.js";
import { HandMarks } from "./handmarks.js";
import { Bookmarks } from "./bookmarks.js";
import { kvGetMigrated, kvSet } from "./storage.js";
import { countStats, escapeHtml } from "./text.core.js";

const $ = id => document.getElementById(id);
const mount = $("editor");
const PAGE_KEY = "cabinet-editor-v3";

export let editorInstance = null;

export function changeFont() {}

export function applyTextOp(id) {
  toast("Редактор не запустился — преобразование недоступно");
  warnOnce("editor-dead", "Операция «" + id + "» требует запущенного редактора");
}

export function getEditorText() {
  return "";
}

export function getEditorJson() {
  return {};
}

export function setEditorText() {}

export function flushDraft() {}
export function setEditorJson() {}
export function sendToOffice(text, note) {
  if (roomName() !== "office") showTab("office");
  if (note) toast(note);
}

if (!mount || !window.TipTapLib) {
  editorFailed(new Error(!mount ? "в разметке нет #editor" : "window.TipTapLib не загрузился"));
} else {
  try {
    initEditor();
  } catch (err) {
    editorFailed(err);
  }
}

function editorFailed(err) {
  warnOnce("editor-init", "Редактор не запустился:", err);


  if (mount) {
    const note = document.createElement("p");
    note.className = "editor-broken";
    note.textContent = "Редактор не запустился — проверьте консоль браузера.";
    mount.appendChild(note);
  }
  toast("Редактор не запустился — остальные функции работают");
}

function initEditor() {
  window.__initTried = true;
  const vp = $("editorScroll");


  let userPages = 1;
  let fontSize = 20;
  const MIN_FS = 14, MAX_FS = 30;
  let draftTimer = null;
  const {Editor: Editor, StarterKit: StarterKit, Underline: Underline, Highlight: Highlight, Extension: Extension} = window.TipTapLib;

  const MarkHighlight = Highlight.configure({ multicolor: true }).extend({
    addAttributes() {
      return {
        color: {
          default: null,
          parseHTML: el => el.getAttribute("data-color") || el.style.backgroundColor,
          renderHTML: attrs => attrs.color ? { "data-color": attrs.color } : {}
        }
      };
    }
  });

  // Отдельная пометка для орфографических ошибок: ошибочные слова красятся
  // в более светлый оттенок текста. Словарная пометка не парсится из HTML
  // (в файлы не пишем её — при чтении отбрасывается) и не имеет команд.
  const MarkSpellErr = Highlight.configure({ multicolor: false }).extend({
    name: "spellErr",
    addAttributes() {
      return { color: { default: null, parseHTML: () => null, renderHTML: () => {} } };
    },
    parseHTML() { return []; },
    renderHTML({ HTMLAttributes }) {
      return ["span", { class: "spell-err-w", ...HTMLAttributes }, 0];
    },
    addCommands() { return {}; },
    addKeyboardShortcuts() { return {}; }
  });

  function changeFontSize(d) {
    fontSize = Math.min(MAX_FS, Math.max(MIN_FS, fontSize + d));
    applyFontSize();
    saveDraft();
  }

  changeFont = changeFontSize;

  const markColor = () => HandMarks.prefs.color;

  const SoftEnter = Extension.create({
    name: "softEnter",
    addKeyboardShortcuts() {
      const size = d => () => {
        changeFontSize(d);
        return true;
      };
      return {
        Enter: () => {
          if (!this.editor.isActive("heading")) return false;
          return this.editor.chain().splitBlock().setParagraph().run();
        },
        "Mod-ArrowUp": () => this.editor.commands.setHighlight({ color: markColor() }),
        "Mod-ArrowDown": () => this.editor.commands.unsetHighlight(),
        "Mod-0": () => this.editor.commands.setParagraph(),
        "Mod-1": () => this.editor.commands.setHeading({
          level: 2
        }),
        "Mod-2": () => this.editor.commands.setHeading({
          level: 3
        }),
        "Mod-=": size(1),
        "Mod-+": size(1),
        "Mod--": size(-1),
        "Mod-k": () => this.editor.commands.toggleItalic(),
        "Mod-л": () => this.editor.commands.toggleItalic(),
        "Mod-я": () => this.editor.commands.undo(),
        "Mod-н": () => this.editor.commands.redo()
      };
    }
  });
  const editor = new Editor({
    element: mount,
    injectCSS: false,
        editorProps: {
          attributes: {
            // родная проверка выключена — подчёркиваем сами (spell-layer)
            spellcheck: "false"
          }
        },
    extensions: [ StarterKit.configure({
      heading: {
        levels: [ 2, 3 ]
      }
    }), Underline, MarkSpellErr, MarkHighlight, SoftEnter, HandMarks.extension(), Bookmarks.extension() ],
    content: ""
  });
  editorInstance = editor;
  mount.addEventListener("mousedown", e => {
    if (e.target !== mount) return;
    const last = mount.lastElementChild;
    if (last && e.clientY > last.getBoundingClientRect().bottom) {
      e.preventDefault();
      editor.commands.focus("end");
    }
  });
  vp && vp.addEventListener("mousedown", e => {
    if (e.target !== vp) return;
    const last = mount.lastElementChild;
    if (last && e.clientY > last.getBoundingClientRect().bottom) {
      e.preventDefault();
      editor.commands.focus("end");
    }
  });
  const paraIO = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (en.isIntersecting) {
        en.target.classList.add("in");
        paraIO.unobserve(en.target);
      }
    }
  }, {
    rootMargin: "0px 0px -8% 0px"
  });
  function observeBlocks() {
    mount.querySelectorAll("p, h2, h3, li").forEach(el => paraIO.observe(el));
  }
  let obsTimer = null;
  editor.on("update", () => {
    clearTimeout(obsTimer);
    obsTimer = setTimeout(observeBlocks, 250);
  });
  const PAGE_SPAN = 8.5;
  function pageHeight() {
    if (vp && vp.clientHeight > 60) return Math.round(vp.clientHeight * PAGE_SPAN);
    const w = mount.clientWidth || 700;
    return Math.round(w * 1.2 * PAGE_SPAN);
  }
  function applyPages() {
    // лист ровно по высоте блока: прокрутка только там, где есть текст
    mount.style.minHeight = `${Math.round(vp.clientHeight)}px`;
    renderMarks();
  }
  function computePages() {
    const natural = Math.ceil(mount.scrollHeight / pageHeight());
    const pages = Math.max(userPages, natural);
    const pc = $("pageCount");
    if (pc) pc.textContent = `стр: ${pages}`;
    renderMarks(pages);
  }
  const marksWrap = document.createElement("div");
  marksWrap.className = "sheet-marks";
  marksWrap.setAttribute("aria-hidden", "true");
  let marksShown = -1;
  function renderMarks(forcePages) {
    if (!vp) return;
    const pages = forcePages != null ? forcePages : Math.max(userPages, Math.ceil(mount.scrollHeight / pageHeight()));
    if (pages === marksShown && marksWrap.childElementCount) return;
    if (pages !== marksShown) {
      marksShown = pages;
      marksWrap.innerHTML = "";
      for (let k = 1; k < pages; k++) {
        const m = document.createElement("div");
        m.className = "page-mark";
        m.style.top = `${Math.round(k * pageHeight())}px`;
        m.innerHTML = `<i>${k + 1}</i>`;
        marksWrap.appendChild(m);
      }
    }
    if (!marksWrap.parentNode) vp.appendChild(marksWrap);
  }
  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      marksShown = -1;
      applyPages();
      computePages();
    }, 120);
  });
  // запас внизу листа: 11 строк, которые «выезжают» при переходе за нижний край
  function applyBottomReserve() {
    const lineH = parseFloat(getComputedStyle(mount).lineHeight) || fontSize * 1.7;
    mount.style.paddingBottom = Math.round(11 * lineH) + "px";
  }

  function applyFontSize() {
    mount.style.fontSize = `${fontSize}px`;
    document.documentElement.style.setProperty("--editor-fs", `${fontSize}px`);
    applyBottomReserve();
  }
  const chain = () => editor.chain().focus();
  const FMT_HANDLERS = {
    bold: () => chain().toggleBold().run(),
    italic: () => chain().toggleItalic().run(),
    underline: () => chain().toggleUnderline().run(),

    hilite: () => chain().toggleHighlight({ color: markColor() }).run(),
    p: () => chain().setParagraph().run(),
    h2: () => chain().toggleHeading({
      level: 2
    }).run(),
    h3: () => chain().toggleHeading({
      level: 3
    }).run(),
    undo: () => editor.chain().focus().undo().run(),
    redo: () => editor.chain().focus().redo().run(),
    sizeDown: () => changeFontSize(-1),
    sizeUp: () => changeFontSize(1)
  };
  document.querySelectorAll("[data-fmt]").forEach(btn => {
    btn.addEventListener("click", () => {
      const h = FMT_HANDLERS[btn.dataset.fmt];
      if (h) h();
    });
  });

  const tools = document.querySelector(".plinth-tools");
  let closeRnPops = () => {};
  tools && tools.addEventListener("pointerdown", e => {
    if (e.target.closest(".rn-select")) return;
    e.preventDefault();
  });

  {

    HandMarks.onChange = saveDraft;

    const rnBtn = $("rnTypeBtn");
    const rnLabel = $("rnTypeLabel");
    const rnPop = $("rnTypePop");
    const rnColorBtn = $("rnColorBtn");
    const rnColorDot = rnColorBtn && rnColorBtn.querySelector(".rn-cdot");
    const rnColorPop = $("rnColorPop");
    const rnClear = $("btnMarksClear");
    const bbHilite = document.querySelector('[data-fmt="hilite"]');
    Object.keys(HandMarks.types).forEach(value => {
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = "pop-item rn-option";
      opt.dataset.type = value;
      opt.setAttribute("role", "option");
      opt.innerHTML = '<i class="rn-check" aria-hidden="true"></i><span>' + HandMarks.types[value] + "</span>";
      opt.addEventListener("click", () => {
        HandMarks.setPrefs({ type: value });
        syncRnUi();
        closeRnPops();
      });
      rnPop.appendChild(opt);
    });
    HandMarks.palette.forEach(({ c, n }) => {
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = "pop-item rn-option rn-coption";
      opt.dataset.color = c;
      opt.setAttribute("role", "option");

      opt.innerHTML = '<i class="rn-check" aria-hidden="true"></i><i class="rn-cdot" data-color="' + c + '" aria-hidden="true"></i><span>' + n + "</span>";
      opt.addEventListener("click", () => {
        HandMarks.setPrefs({ color: c });
        syncRnUi();
        closeRnPops();
      });
      rnColorPop.appendChild(opt);
    });
    function syncRnUi() {
      rnLabel.textContent = HandMarks.types[HandMarks.prefs.type] || HandMarks.prefs.type;
      rnPop.querySelectorAll(".rn-option").forEach(opt => {
        opt.classList.toggle("active", opt.dataset.type === HandMarks.prefs.type);
        opt.setAttribute("aria-selected", String(opt.dataset.type === HandMarks.prefs.type));
      });

      rnColorBtn.dataset.color = HandMarks.prefs.color;
      if (rnColorDot) rnColorDot.dataset.color = HandMarks.prefs.color;
      if (bbHilite) bbHilite.dataset.color = HandMarks.prefs.color;
      rnColorPop.querySelectorAll(".rn-coption").forEach(opt => {
        opt.classList.toggle("active", opt.dataset.color === HandMarks.prefs.color);
        opt.setAttribute("aria-selected", String(opt.dataset.color === HandMarks.prefs.color));
      });
    }
    closeRnPops = () => {
      [[rnBtn, rnPop], [rnColorBtn, rnColorPop]].forEach(([btn, pop]) => {
        if (pop.hidden) return;
        pop.hidden = true;
        btn.setAttribute("aria-expanded", "false");
      });
    };
    rnBtn.addEventListener("click", () => {
      const willOpen = rnPop.hidden;
      closeRnPops();
      rnPop.hidden = !willOpen;
      rnBtn.setAttribute("aria-expanded", String(willOpen));
    });
    rnColorBtn.addEventListener("click", () => {
      const willOpen = rnColorPop.hidden;
      closeRnPops();
      rnColorPop.hidden = !willOpen;
      rnColorBtn.setAttribute("aria-expanded", String(willOpen));
    });

    document.addEventListener("click", e => {
      if (e.target.closest(".rn-select")) return;
      closeRnPops();
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") closeRnPops();
    });
    rnClear.addEventListener("click", () => {
      const had = HandMarks.count();
      if (!had) return toast("Пометок нет");
      HandMarks.clear();
      toast("Все пометки убраны");
    });
    syncRnUi();

    let rnAlt = false, rnPending = false, rnErase = false;
    const rnReset = () => { rnAlt = false; rnPending = false; rnErase = false; };
    window.addEventListener("keydown", e => {
      if (e.code !== "AltLeft" && e.code !== "AltRight") return;
      if (e.repeat) return;
      if (e.ctrlKey || e.metaKey) return;
      rnAlt = true;
      rnPending = false;
      rnErase = e.shiftKey;
    }, true);
    window.addEventListener("keyup", e => {
      if (e.code !== "AltLeft" && e.code !== "AltRight") return;
      e.preventDefault();
      if (e.shiftKey) rnErase = true;
      if (rnPending) rnCommit();
      rnReset();
    }, true);
    window.addEventListener("blur", rnReset);
    editor.on("selectionUpdate", () => {
      if (!rnAlt) return;
      rnPending = !editor.state.selection.empty;
    });
    document.addEventListener("mouseup", e => {
      if (!rnAlt || !rnPending) return;
      if (e.shiftKey) rnErase = true;
      if ((mount.contains(e.target) || vp && vp.contains(e.target))) rnCommit();
    });
    function rnCommit() {
      if (!rnPending) return;
      rnPending = false;
      if (rnErase) {
        const { from, to } = editor.state.selection;
        const n = HandMarks.erase(from, to);
        toast(n ? "Снято пометок: " + n : "В выделении нет пометок");
        return;
      }
      const before = HandMarks.count();
      editor.commands.addHandMark();
      if (HandMarks.count() < before) toast("Пометка снята");
    }
  }

  {
    Bookmarks.onChange = saveDraft;
    window.addEventListener("bm-toast", e => toast(e.detail));
    $("btnBookmark").addEventListener("click", () => {
      const { from, to } = editor.state.selection;
      const id = from < to ? Bookmarks.add(from, to) : null;
      if (!id) return toast("Выделите текст — на нём ставится закладка");
      Bookmarks.open(id);
    });
    vp && vp.addEventListener("scroll", Bookmarks.relayout, { passive: true });
  }

  function updateActiveStates() {
    const set = (fmt, active) => {
      const el = document.querySelector(`[data-fmt="${fmt}"]`);
      if (el) el.classList.toggle("active", active);
    };
    set("bold", editor.isActive("bold"));
    set("italic", editor.isActive("italic"));
    set("underline", editor.isActive("underline"));
    set("hilite", editor.isActive("highlight"));
  }
  editor.on("transaction", updateActiveStates);
  function textToDocHtml(text) {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    return lines.map(l => `<p>${escapeHtml(l) || "<br>"}</p>`).join("");
  }
  function replaceWholeDoc(html) {
    return editor.chain().insertContentAt({
      from: 0,
      to: editor.state.doc.content.size
    }, html, {
      updateSelection: true
    }).run();
  }
  applyTextOp = function realApplyTextOp(id) {
    const preset = PRESETS.find(p => p.id === id);
    if (!preset) return;
    const text = getEditorText();
    if (!text.trim()) return toast("Текст пуст — нечего преобразовывать");
    const result = preset.fn(text);
    if (result === text) return toast("Изменений нет");
    replaceWholeDoc(textToDocHtml(result));
    toast(`Готово: ${preset.title}`);
  };
  getEditorText = function realGetEditorText() {
    return editor.getText({
      blockSeparator: "\n"
    });
  };
  // Словарная пометка spellErr — только визуал: в файлы и черновик не пишем.
  function spellCleanJson(json) {
    const walk = n => {
      if (n.marks) n.marks = n.marks.filter(m => m.type !== "spellErr");
      if (Array.isArray(n.content)) n.content.forEach(walk);
      return n;
    };
    return walk(json);
  }
  getEditorJson = function realGetEditorJson() {
    return spellCleanJson(editor.getJSON());
  };
  setEditorText = function realSetEditorText(text) {
    if (!text || !text.trim()) {
      editor.commands.clearContent(true);
    } else {
      replaceWholeDoc(textToDocHtml(text));
    }
    editor.commands.focus();
    if (vp) vp.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  };
  sendToOffice = function realSendToOffice(text, note) {
    if (roomName() !== "office") showTab("office");
    setEditorText(text);
    if (note) toast(note);
  };
  setEditorJson = function realSetEditorJson(json, note) {
    editor.commands.setContent(json, {
      emitUpdate: true,
      errorOnInvalidContent: false
    });
    editor.commands.focus();
    if (note) toast(note);
  };
  editor.on("selectionUpdate", updateLiveCount);

  // — Проверка орфографии: словарь Ханспелл прямо на странице (lib/nspell + dict/) —
  // Подчёркивание рисуем сами через CSS Custom Highlight API (мягкая волнистая линия),
  // потому что встроенная отрисовка ошибок в движке окна работает ненадёжно.
  let nspell = null;
  let nspellLoading = false;
  const spellKnown = new Map(); // слово → ошибка? (кэш проверенных)
  let spellWrongNow = new Set(); // ошибки, присутствующие в документе сейчас
  let spellTimer = null;

  const SPELL_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

  function loadSpell() {
    if (nspell || nspellLoading) return;
    nspellLoading = true;
    Promise.all([
      import("../lib/nspell/nspell.esm.js"),
      fetch("../dict/ru_RU.aff").then(r => r.text()),
      fetch("../dict/ru_RU.dic").then(r => r.text())
    ]).then(([mod, aff, dic]) => {
      nspell = mod.default(aff, dic);
      spellCheckDoc();
    }).catch(err => warnOnce("spell-load", "Словарь орфографии не загружен:", err));
  }

  function spellCheckDoc() {
    if (!nspell) return;
    const wrong = new Set();
    const ranges = [];
    editor.state.doc.descendants((node, pos) => {
      if (!node.isTextblock || !node.isBlock) return;
      const text = node.textContent;
      if (!text) return;
      SPELL_RE.lastIndex = 0;
      let m;
      while ((m = SPELL_RE.exec(text))) {
        const w = m[0];
        if (w.length < 2 || !/[а-яёА-ЯЁ]/.test(w)) continue;
        const lw = w.toLowerCase();
        let bad = spellKnown.get(lw);
        if (bad === undefined) {
          bad = !spellAccepted.has(lw) && !nspell.spell(lw).correct;
          if (spellKnown.size < 20000) spellKnown.set(lw, bad);
        }
        if (bad) {
          wrong.add(lw);
          ranges.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length });
        }
      }
    });
    spellWrongNow = wrong;
    applySpellMarks(ranges);
  }

  // Ошибочные слова получают пометку spellErr → CSS красит текст в светлый оттенок.
  function applySpellMarks(ranges) {
    const type = editor.schema.marks.spellErr;
    if (!type) return;
    const tr = editor.state.tr;
    tr.removeMark(0, editor.state.doc.content.size, type);
    for (const r of ranges) tr.addMark(r.from, r.to, type.create());
    tr.setMeta("spell", true);
    tr.setMeta("addToHistory", false);
    spellApplying = true;
    try { editor.view.dispatch(tr); } finally { spellApplying = false; }
  }

  // Слово посчитано правильным: запоминаем навсегда (localStorage) и перекрашиваем.
  const spellAccepted = new Set((() => {
    try { return JSON.parse(lsGet("cabinet-spell-ok") || "[]"); } catch { return []; }
  })());

  function acceptSpellWord(word) {
    const lw = word.toLowerCase();
    spellAccepted.add(lw);
    spellKnown.set(lw, false);
    try { lsSet("cabinet-spell-ok", JSON.stringify([...spellAccepted])); } catch {}
    spellCheckDoc();
  }

  let spellApplying = false;

  // Каретка при наборе держится в нижней трети блока (как в текстовых процессорах):
  // после переноса строки редактор иногда перескакивает слишком глубоко — возвращаем
  // её в удобную зону одним плавным сдвигом.
  let spellAnim = null;

  function keepCaretComfortable() {
    try {
      const sel = window.getSelection();
      if (!sel.rangeCount) return;
      const r = sel.getRangeAt(0).getBoundingClientRect();
      if (!r.height) return;
      const vr = vp.getBoundingClientRect();
      // вид сдвигается РОВНО на величину переноса: новая строка остаётся
      // у нижнего края, никакой перескоки в середину
      // как в LibreOffice: каретка пересекла нижний край — выезжает 9 строк,
      // плавно
      if (r.bottom > vr.bottom - 12) {
        const lineH = parseFloat(getComputedStyle(mount).lineHeight) || 34;
        const target = Math.max(0, vp.scrollTop + (r.bottom - (vr.bottom - 11 * lineH)));
        // плавная анимация вручную: браузерный smooth сбивается прокруткой редактора
        if (document.documentElement.classList.contains("perf")) { vp.scrollTop = target; }
        else {
          if (spellAnim) cancelAnimationFrame(spellAnim);
          const start = vp.scrollTop, t0 = performance.now(), dur = 200;
          const step = t => {
            const k = Math.min(1, (t - t0) / dur);
            vp.scrollTop = start + (target - start) * (1 - Math.pow(1 - k, 2));
            if (k < 1) spellAnim = requestAnimationFrame(step);
          };
          spellAnim = requestAnimationFrame(step);
        }
      }
    } catch {}
  }

  function scheduleSpell() {
    // Полная перепроверка (и перекраска) — через 700 мс после правки.
    clearTimeout(spellTimer);
    spellTimer = setTimeout(spellCheckDoc, 700);
  }

  // Слово под курсором правого клика + его границы в документе.
  function wordRangeAt(x, y) {
    const coords = editor.view.posAtCoords({ left: x, top: y });
    if (!coords || coords.pos == null) return null;
    const $p = editor.state.doc.resolve(Math.min(coords.pos, editor.state.doc.content.size));
    if (!$p.parent.isTextblock) return null;
    const text = $p.parent.textContent;
    const off = Math.min($p.parentOffset, text.length);
    SPELL_RE.lastIndex = 0;
    let m;
    while ((m = SPELL_RE.exec(text))) {
      if (off >= m.index && off <= m.index + m[0].length) {
        const word = m[0];
        if (!spellWrongNow.has(word.toLowerCase())) return null;
        const start = $p.start() + m.index;
        return { word, from: start, to: start + word.length };
      }
    }
    return null;
  }

  mount.addEventListener("contextmenu", e => {
    const hit = wordRangeAt(e.clientX, e.clientY);
    if (!hit) {
      closeSpellPopup(true);
      return;
    }
    e.preventDefault();
    const suggestions = nspell ? nspell.suggest(hit.word).slice(0, 6) : [];
    openSpellPopup(e.clientX, e.clientY, hit, suggestions);
  });

  // Попап вариантов — свой, в стиле приложения, без чужих окон и без фокуса-перетасовки.
  const spellPop = document.createElement("div");
  spellPop.className = "pop spell-pop";
  spellPop.hidden = true;
  document.body.appendChild(spellPop);
  let spellOpen = false;
  let spellOnDocDown = null;

  function openSpellPopup(x, y, hit, suggestions) {
    spellPop.innerHTML = suggestions.map(s =>
      `<button type="button" class="pop-item" data-suggest="${escapeHtml(s)}">${escapeHtml(s)}</button>`
    ).join("") +
      `<div class="pop-sep"></div>` +
      `<button type="button" class="pop-item" data-ok="1">Правильно</button>`;
    spellPop.dataset.word = hit.word;
    spellPop.hidden = false;
    spellOpen = true;
    const w = spellPop.offsetWidth, h = spellPop.offsetHeight;
    spellPop.style.left = Math.min(Math.max(4, x), innerWidth - w - 4) + "px";
    spellPop.style.top = Math.min(Math.max(4, y), innerHeight - h - 4) + "px";
    spellOnDocDown = ev => {
      if (!spellPop.contains(ev.target)) closeSpellPopup(true);
    };
    document.addEventListener("mousedown", spellOnDocDown, true);
    spellPop.dataset.from = hit.from;
    spellPop.dataset.to = hit.to;
  }

  function closeSpellPopup(reportCancel) {
    if (!spellOpen) return;
    spellOpen = false;
    spellPop.hidden = true;
    document.removeEventListener("mousedown", spellOnDocDown, true);
  }

  spellPop.addEventListener("mousedown", ev => ev.stopPropagation());
  spellPop.addEventListener("click", ev => {
    const b = ev.target.closest(".pop-item");
    if (!b) return;
    if (b.dataset.ok) {
      acceptSpellWord(spellPop.dataset.word || "");
      closeSpellPopup(false);
      return;
    }
    editor.chain().focus().insertContentAt(
      { from: Number(spellPop.dataset.from), to: Number(spellPop.dataset.to) },
      b.dataset.suggest
    ).run();
    closeSpellPopup(false);
  });
  document.addEventListener("keydown", ev => {
    if (ev.key === "Escape") closeSpellPopup(true);
  });

  loadSpell();
  function updateStats() {
    const s = countStats(getEditorText());
    const map = {
      stChars: s.chars,
      stCharsNS: s.charsNS,
      stWords: s.words,
      stSent: s.sentences,
      stLines: s.lines,
      stUnique: s.unique,
      stRead: s.read,
      stSpeak: s.speak,
      stTokens: s.tokens
    };
    for (const id in map) $(id).textContent = fmtNum(map[id]);
  }
  function fmtNum(n) {
    return n >= 100 ? Math.round(n).toLocaleString("ru") : (Math.round(n * 10) / 10).toLocaleString("ru");
  }
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const payload = JSON.stringify({
        json: spellCleanJson(editor.getJSON()),
        pages: userPages,
        fs: fontSize,
        marks: HandMarks.serialize(),
        bookmarks: Bookmarks.serialize()
      });
      kvSet(PAGE_KEY, payload, "черновик").catch(() => {});
    }, 500);
  }
  flushDraft = function realFlushDraft() {
    clearTimeout(draftTimer);
    const payload = JSON.stringify({
      json: spellCleanJson(editor.getJSON()),
      pages: userPages,
      fs: fontSize,
      marks: HandMarks.serialize(),
      bookmarks: Bookmarks.serialize()
    });
    kvSet(PAGE_KEY, payload, "черновик").catch(() => {});
  };

  async function loadDraft() {
    try {
      const raw = await kvGetMigrated(PAGE_KEY);
      const d = JSON.parse(raw || "null");
      if (raw && !d) warnDraftBroken(new Error("черновик не является JSON"));
      if (d) {
        if (d.json) {
          editor.commands.setContent(d.json, {
            emitUpdate: false,
            errorOnInvalidContent: false
          });
        } else if (d.html) {
          editor.commands.setContent(d.html, {
            emitUpdate: false,
            errorOnInvalidContent: false
          });
        }

        userPages = Math.max(1, Math.min(99, Math.round(Number(d.pages) || 1)));
        fontSize = d.fs || 20;
        HandMarks.restore(d.marks || null);
        Bookmarks.restore(d.bookmarks || null);
      }
    } catch (err) {
      warnDraftBroken(err);
    }
    applyFontSize();
    applyPages();
    updateStats();
    computePages();
    // Программная установка курсора при запуске ломает проверку орфографии у
    // contenteditable в движке (известная проблема WebView2/Chromium): подчёркивание
    // снимается через мгновение и не возвращается. Курсор появится по первому клику.
  }
  function warnDraftBroken(err) {
    console.warn("[t] черновик не восстановился — файл повреждён:", err);
  }
  function updateLiveCount() {
    const el = $("liveCount");
    if (!el) return;
    const sel = editor.state.selection;
    const text = sel.empty
      ? editor.getText({ blockSeparator: "\n" })
      : editor.state.doc.textBetween(sel.from, sel.to, "\n");
    const s = countStats(text);
    el.textContent = `${s.words} / ${s.chars}`;
  }

  function onEditorUpdate() {
    normalizeEmptyHeading();
    updateStats();
    updateLiveCount();
    computePages();
    saveDraft();
    if (!spellApplying) scheduleSpell();
    requestAnimationFrame(keepCaretComfortable);
    mount.dispatchEvent(new CustomEvent("editorinput", {
      bubbles: true
    }));
  }
  function normalizeEmptyHeading() {
    const node = editor.state.doc.firstChild;
    if (editor.state.doc.childCount === 1 && node.type.name === "heading" && node.content.size === 0) {
      editor.commands.setParagraph();
    }
  }
  editor.on("update", onEditorUpdate);
  loadDraft();
  observeBlocks();
}
