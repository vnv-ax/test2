

import { lsGet, lsSet } from "./common.js";
import { lineRects, sameBoxes, boxesFor } from "./marks.geometry.js";

  const TYPES = {
    "underline": "Подчеркнуть",
    "box": "Рамка",
    "circle": "Овал",
    "highlight": "Маркер",
    "strike-through": "Зачеркнуть",
    "crossed-off": "Крест",
    "bracket": "Скобки"
  };

  const PALETTE = [
    { c: "#ff5c5c", n: "Красный" },
    { c: "#ffb020", n: "Янтарь" },
    { c: "#43d17c", n: "Зелёный" },
    { c: "#4da3ff", n: "Синий" },
    { c: "#c48bff", n: "Лиловый" }
  ];

  const PREFS_KEY = "cabinet-handmark";
  const DRAW_MS = 750;
  const MAX_ITEMS = 500;

  let prefs = { type: "underline", color: PALETTE[0].c };
  try {
    const saved = JSON.parse(lsGet(PREFS_KEY) || "null");
    if (saved && TYPES[saved.type] && isValidColor(saved.color)) prefs = { type: saved.type, color: saved.color };
  } catch {}

  function isValidColor(c) {
    return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);
  }

  function savePrefs() {
    lsSet(PREFS_KEY, JSON.stringify(prefs));
  }

  function setPrefs(patch) {
    if (patch.type && TYPES[patch.type]) prefs.type = patch.type;
    if (patch.color && isValidColor(patch.color)) prefs.color = patch.color;
    savePrefs();
  }

  const store = {
    editor: null,
    overlay: null,
    seq: 0,
    items: [],
    hosts: new Map(),
    raf: 0,
    ro: null,
    rev: 0,          // номер поколения раскладки: меняется, когда сдвинулся текст или лист
    destroyed: false,
    pendingRestore: null
  };

  function drawItem(item, overlayBox) {
    const boxes = boxesFor(lineRects(store.editor.view, item.from, item.to), overlayBox);
    const entry = store.hosts.get(item.id);
    if (entry && sameBoxes(entry.boxes, boxes)) return;

    if (entry && entry.hosts.length === boxes.length) {
      entry.boxes = boxes;
      entry.hosts.forEach((h, i) => {
        h.el.style.left = boxes[i].left + "px";
        h.el.style.top = boxes[i].top + "px";
        h.el.style.width = boxes[i].width + "px";
        h.el.style.height = boxes[i].height + "px";
        h.ann.show();
      });
      return;
    }

    disposeEntry(entry);
    store.hosts.delete(item.id);
    if (!boxes.length) return;
    const hosts = boxes.map(b => {
      const el = document.createElement("i");
      el.className = "rn-host";
      el.style.left = b.left + "px";
      el.style.top = b.top + "px";
      el.style.width = b.width + "px";
      el.style.height = b.height + "px";
      store.overlay.appendChild(el);
      const ann = window.RoughNotation.annotate(el, {
        type: item.type,
        color: item.color,
        strokeWidth: 2,
        padding: 3,
        animate: true,
        animationDuration: DRAW_MS,
        iterations: 2,
        brackets: item.type === "bracket" ? "left" : undefined
      });
      ann.show();
      return { el, ann };
    });
    store.hosts.set(item.id, { boxes, hosts });
  }

  function disposeEntry(entry) {
    if (!entry) return;
    for (const h of entry.hosts) {
      try { h.ann.remove(); } catch {}
      h.el.remove();
    }
  }

  function layout() {
    store.raf = 0;
    const ed = store.editor;
    if (!ed || store.destroyed || !store.overlay || !window.RoughNotation) return;
    const overlayBox = store.overlay.getBoundingClientRect();
    const size = ed.state.doc.content.size;
    // Полоса экрана в координатах документа: всё, что далеко за ней,
    // не измеряется вовсе — на большом листе это экономит всю раскладку.
    let visFrom = 0, visTo = size;
    try {
      const r = ed.view.dom.getBoundingClientRect();
      const a = ed.view.posAtCoords({ left: r.left + 10, top: r.top - 600 });
      const b = ed.view.posAtCoords({ left: r.left + 10, top: r.bottom + 600 });
      if (a != null) visFrom = a.pos;
      if (b != null) visTo = b.pos;
    } catch {}
    const alive = new Set();
    for (const item of store.items) {
      if (item.to > item.from && item.to <= size) {
        alive.add(item.id);
        if (item.to < visFrom - 400 || item.from > visTo + 400) continue;
        // пока текст и лист не двигались, строку не пересчитываем
        const entry = store.hosts.get(item.id);
        if (entry && entry.rev === store.rev) continue;
        drawItem(item, overlayBox);
        const drawn = store.hosts.get(item.id);
        if (drawn) drawn.rev = store.rev;
      }
    }
    for (const id of Array.from(store.hosts.keys())) {
      if (!alive.has(id)) {
        disposeEntry(store.hosts.get(id));
        store.hosts.delete(id);
      }
    }
  }

  function queueLayout() {
    if (store.raf || store.destroyed) return;
    store.raf = requestAnimationFrame(layout);
  }

  function remap(mapping) {
    store.rev++;
    if (!store.items.length) return;
    const doc = store.editor.state.doc;
    const kept = [];
    for (const item of store.items) {

      const from = mapping.map(item.from, 1);
      const to = mapping.map(item.to, -1);
      if (to <= from) continue;
      item.from = Math.max(0, Math.min(from, doc.content.size));
      item.to = Math.max(item.from, Math.min(to, doc.content.size));
      item.text = doc.textBetween(item.from, item.to, "\n");
      kept.push(item);
    }
    store.items = kept;
  }

  function toggleHits(from, to) {
    const hits = [];
    for (const m of store.items) {
      const inter = Math.min(to, m.to) - Math.max(from, m.from);
      if (inter <= 0) continue;
      const selInside = from >= m.from && to <= m.to;
      const markInside = m.from >= from && m.to <= to;
      if (selInside || markInside || inter * 2 >= m.to - m.from) hits.push(m.id);
    }
    return hits;
  }

  function removeByIds(ids) {
    if (!ids.length) return 0;
    const dead = new Set(ids);
    store.items = store.items.filter(m => !dead.has(m.id));
    notifyChange();
    queueLayout();
    return dead.size;
  }

  function addOrToggle(from, to, attrs) {
    const hits = toggleHits(from, to);
    if (hits.length) {
      removeByIds(hits);
      return null;
    }
    return addItem(from, to, attrs);
  }

  function eraseRange(from, to) {
    if (!store.editor) return 0;
    const size = store.editor.state.doc.content.size;
    const a = Math.max(0, Math.min(from, size));
    const b = Math.max(0, Math.min(to, size));
    const kept = [];
    let removed = 0;
    for (const m of store.items) {
      if (Math.min(b, m.to) - Math.max(a, m.from) > 0) removed++; else kept.push(m);
    }
    if (removed) {
      store.items = kept;
      notifyChange();
      queueLayout();
    }
    return removed;
  }

  function addItem(from, to, attrs) {
    const ed = store.editor;
    if (!ed || !(to > from)) return null;
    const doc = ed.state.doc;
    if (from < 0 || to > doc.content.size) return null;
    const text = doc.textBetween(from, to, "\n");
    if (!text.trim()) return null;
    if (store.items.length >= MAX_ITEMS) return null;
    const a = attrs || {};
    const item = {
      id: "hm" + (++store.seq) + "-" + Math.random().toString(36).slice(2, 8),
      from,
      to,
      type: TYPES[a.type] ? a.type : prefs.type,
      color: isValidColor(a.color) ? a.color : prefs.color,
      text
    };
    store.items.push(item);
    notifyChange();
    queueLayout();
    return item;
  }

  function clearAll() {
    if (!store.items.length) return false;
    store.items = [];
    notifyChange();
    queueLayout();
    return true;
  }

  function notifyChange() {

    if (typeof HandMarks?.onChange === "function") {
      try { HandMarks.onChange(); } catch {}
    }
  }

  function attach(editor) {
    store.editor = editor;
    const scroller = editor.view.dom.closest(".sheet-scroll") || editor.view.dom.parentElement;
    const overlay = document.createElement("div");
    overlay.className = "rn-overlay";
    overlay.setAttribute("aria-hidden", "true");
    if (scroller) {

      scroller.insertBefore(overlay, scroller.firstElementChild);
    }
    store.overlay = overlay;
    // ResizeObserver на весь редактор при content-visibility срабатывает на
    // каждый абзац, вошедший в экран, — это цикл раскладок на каждый кадр.
    // Вместо него релayout по скроллу (ниже) и по правкам текста.
    window.addEventListener("resize", () => { store.rev++; queueLayout(); }, { passive: true });
    // Абзацы вне экрана не раскладываются (content-visibility), поэтому при
    // прокрутке пометки дорисовываются, когда их строки появляются. Не чаще,
    // чем раз в 180 мс, и только для полосы у экрана — это дёшево.
    let lastScrollLayout = 0;
    (editor.view.dom.closest(".scroller") || window).addEventListener("scroll", () => {
      const now = performance.now();
      if (now - lastScrollLayout < 180) return;
      lastScrollLayout = now;
      store.rev++;
      queueLayout();
    }, { passive: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => queueLayout()).catch(() => {});
    if (store.pendingRestore !== null) {
      const pending = store.pendingRestore;
      store.pendingRestore = null;
      restore(pending);
    }
    queueLayout();
  }

  function destroy() {
    store.destroyed = true;
    if (store.ro) { store.ro.disconnect(); store.ro = null; }
    window.removeEventListener("resize", queueLayout);
    for (const entry of store.hosts.values()) disposeEntry(entry);
    store.hosts.clear();
    store.items = [];
    if (store.overlay) { store.overlay.remove(); store.overlay = null; }
  }

  function makeExtension() {
    const HandMarkExt = window.TipTapLib.Extension.create({
      name: "handMark",
      addCommands() {
        return {

          addHandMark: attrs => ({ editor }) => {
            const { from, to } = editor.state.selection;
            if (from === to) return false;
            addOrToggle(from, to, attrs);
            return true;
          },

          clearHandMarks: () => () => clearAll()
        };
      },
      onCreate() {
        attach(this.editor);
      },
      onTransaction({ transaction }) {
        if (!store.editor || store.destroyed) return;
        // смена выделения раскладку не двигает — считаем только после правки текста
        if (transaction.docChanged) { remap(transaction.mapping); queueLayout(); }
      },
      onDestroy() {
        destroy();
      }
    });
    return HandMarkExt;
  }

  function serialize() {
    return {
      v: 1,
      items: store.items.map(it => ({ id: it.id, from: it.from, to: it.to, type: it.type, color: it.color, text: it.text }))
    };
  }

  function restore(data) {
    if (!store.editor) {
      store.pendingRestore = data || null;
      return;
    }
    store.rev++;
    store.items = [];
    store.seq = 0;
    const doc = store.editor.state.doc;
    if (data && Array.isArray(data.items)) {
      let dropped = 0;
      for (const raw of data.items.slice(0, MAX_ITEMS)) {
        try {
          const from = Math.round(Number(raw.from));
          const to = Math.round(Number(raw.to));
          if (!(from >= 1 && to > from && to <= doc.content.size)) { dropped++; continue; }
          const $f = doc.resolve(from);
          const $t = doc.resolve(to);
          if (!$f.parent.isTextblock || !$t.parent.isTextblock) { dropped++; continue; }
          const text = doc.textBetween(from, to, "\n");
          if (typeof raw.text === "string" && text !== raw.text) { dropped++; continue; }
          if (!TYPES[raw.type] || !isValidColor(raw.color)) { dropped++; continue; }
          store.items.push({
            id: String(raw.id || "hm" + (++store.seq) + "-r"),
            from,
            to,
            type: raw.type,
            color: raw.color,
            text
          });
        } catch { dropped++; }
      }
      if (dropped) console.info("Акценты: " + dropped + " не восстановлено (текст не сошёлся)");
    }
    queueLayout();
  }

  export const HandMarks = {
    extension: () => window.TipTapLib ? makeExtension() : null,
    types: TYPES,
    palette: PALETTE,
    prefs,
    setPrefs,
    add: (from, to, attrs) => addItem(from, to, attrs),

    toggle: (from, to, attrs) => addOrToggle(from, to, attrs),

    erase: (from, to) => eraseRange(from, to),
    clear: () => clearAll(),
    count: () => store.items.length,
    items: () => store.items.slice(),
    serialize,
    restore,
    relayout: () => queueLayout(),

    onChange: null
  };
