
import { lineRects, sameBoxes, boxesFor } from "./marks.geometry.js";

  const MAX_ITEMS = 300;

  const store = {
    editor: null,
    overlay: null,
    pop: null,
    popFor: null,
    seq: 0,
    items: [],
    hosts: new Map(),
    raf: 0,
    fallback: 0,
    ro: null,
    rev: 0,          // номер поколения раскладки: меняется, когда сдвинулся текст или лист
    destroyed: false,
    pendingRestore: null
  };

  const SVG_BOOKMARK = '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M168 32H88A24 24 0 0 0 64 56V224a8 8 0 0 0 12.24 6.78L128 199.42l51.77 31.36A8 8 0 0 0 192 224V56A24 24 0 0 0 168 32Zm8 177.11-43.76-26.53a8 8 0 0 0-8.23 0L80 209.11V56a8 8 0 0 1 8-8h80a8 8 0 0 1 8 8Z"></path></svg>';

  const pinFor = id => store.overlay.querySelector(`.bm-pin[data-bm-id="${id}"]`);
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const WEEKDAYS = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  const fmtWhen = t => {
    if (!t) return "";
    const d = new Date(t), p = n => String(n).padStart(2, "0");
    return `${d.getDate()} ${MONTHS[d.getMonth()]} · ${WEEKDAYS[d.getDay()]} · ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  function drawItem(item, overlayBox) {
    const boxes = boxesFor(lineRects(store.editor.view, item.from, item.to), overlayBox);
    const entry = store.hosts.get(item.id);
    if (entry && sameBoxes(entry.boxes, boxes)) {
      updatePin(item);
      return;
    }

    if (entry) { entry.el.remove(); store.hosts.delete(item.id); }
    if (!boxes.length) return;

    const el = document.createElement("i");
    el.className = "bm-host";
    el.dataset.bmId = item.id;
    el.style.left = boxes[0].left + "px";
    el.style.top = boxes[0].top + "px";
    el.style.width = Math.max(...boxes.map(b => b.left + b.width)) - boxes[0].left + "px";
    el.style.height = Math.max(...boxes.map(b => b.top + b.height)) - boxes[0].top + "px";

    for (const b of boxes) {
      const stripe = document.createElement("u");
      stripe.style.left = `${b.left - boxes[0].left}px`;
      stripe.style.top = `${b.top - boxes[0].top}px`;
      stripe.style.width = `${b.width}px`;
      stripe.style.height = `${b.height}px`;
      el.appendChild(stripe);
    }
    store.overlay.appendChild(el);
    store.hosts.set(item.id, { boxes, el });

    updatePin(item, boxes[0].top);
  }

  function updatePin(item, top) {
    let pin = store.overlay.querySelector(`.bm-pin[data-bm-id="${item.id}"]`);
    if (!pin) {
      pin = document.createElement("button");
      pin.type = "button";
      pin.className = "bm-pin";
      pin.dataset.bmId = item.id;
      pin.innerHTML = SVG_BOOKMARK;
      pin.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        openPop(item.id);
      });
      store.overlay.appendChild(pin);
    }
    if (top != null) pin.style.top = `${Math.round(top)}px`;
    pin.setAttribute("aria-label", item.comment ? "Закладка: открыть комментарий" : "Закладка: написать комментарий");
    if (item.comment) pin.classList.add("has-note"); else pin.classList.remove("has-note");
  }

  function layout() {
    store.raf = 0;
    clearTimeout(store.fallback);
    const ed = store.editor;
    if (!ed || store.destroyed || !store.overlay) return;
    const overlayBox = store.overlay.getBoundingClientRect();
    const size = ed.state.doc.content.size;
    // Полоса экрана в координатах документа: дальние закладки не измеряются.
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
    for (const [id, entry] of Array.from(store.hosts)) {
      if (!alive.has(id)) {
        entry.el.remove();
        store.hosts.delete(id);
      }
    }
    for (const el of Array.from(store.overlay.querySelectorAll(".bm-pin"))) {
      if (!alive.has(el.dataset.bmId)) el.remove();
    }

    const stacked = Array.from(store.overlay.querySelectorAll(".bm-pin"))
      .sort((a, b) => parseInt(a.style.top) - parseInt(b.style.top));
    let lastTop = -100;
    for (const el of stacked) {
      let top = parseInt(el.style.top);
      if (top - lastTop < 22) top = lastTop + 22;
      el.style.top = `${top}px`;
      lastTop = top;
    }
    if (store.popFor && !alive.has(store.popFor)) closePop();
    else if (store.popFor) positionPop();
  }

  function queueLayout() {
    if (store.raf || store.destroyed) return;

    store.raf = requestAnimationFrame(() => { clearTimeout(store.fallback); layout(); });
    store.fallback = setTimeout(() => { cancelAnimationFrame(store.raf); layout(); }, 200);
  }

  function remap(mapping) {
    if (!store.items.length) return;
    const doc = store.editor.state.doc;
    store.rev++;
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

  function notifyChange() {
    if (typeof Bookmarks?.onChange === "function") {
      try { Bookmarks.onChange(); } catch {}
    }
  }

  function addItem(from, to) {
    const ed = store.editor;
    if (!ed || !(to > from)) return null;
    const doc = ed.state.doc;
    if (from < 0 || to > doc.content.size) return null;
    const text = doc.textBetween(from, to, "\n");
    if (!text.trim()) return null;
    const hit = store.items.find(m => Math.min(to, m.to) - Math.max(from, m.from) > 0);
    if (hit) return hit.id;
    if (store.items.length >= MAX_ITEMS) return null;
    const item = {
      id: "bm" + (++store.seq) + "-" + Math.random().toString(36).slice(2, 8),
      from,
      to,
      t: Date.now(),
      comment: "",
      text
    };
    store.items.push(item);
    notifyChange();
    queueLayout();
    return item.id;
  }

  function setComment(id, comment) {
    const item = store.items.find(i => i.id === id);
    if (!item) return false;
    item.comment = String(comment || "");
    notifyChange();
    queueLayout();
    return true;
  }

  function removeById(id) {
    const before = store.items.length;
    store.items = store.items.filter(i => i.id !== id);
    if (store.items.length === before) return false;
    notifyChange();
    queueLayout();
    return true;
  }

  function clearAll() {
    if (!store.items.length) return false;
    store.items = [];
    notifyChange();
    queueLayout();
    return true;
  }

  // Лента закладки: ложится ровно на первую строку выделения (дата, комментарий,
  // Пузырь закладки: слева от метки, в нём — дата, день недели, время и комментарий.
  // Кнопки «Сохранить» нет: комментарий записывается сразу при вводе,
  // закрытие любым способом ничего не теряет.
  function ensurePop() {
    if (store.pop) return store.pop;
    const pop = document.createElement("div");
    pop.className = "glass drop bm-pop";
    pop.hidden = true;
    pop.innerHTML =
      '<p class="bm-when"></p>' +
      '<textarea class="bm-note" rows="3" placeholder="Комментарий к выделенному тексту…"></textarea>' +
      '<div class="bm-pop-tools">' +
      '<button type="button" class="tray-btn bm-del">Удалить</button>' +
      '</div>';
    document.body.appendChild(pop);
    const ta = pop.querySelector(".bm-note");
    ta.addEventListener("input", () => {
      if (store.popFor) setComment(store.popFor, ta.value.trim());
    });
    pop.querySelector(".bm-del").addEventListener("click", () => {
      const id = store.popFor;
      closePop(false);
      if (id) {
        removeById(id);
        try { window.dispatchEvent(new CustomEvent("bm-toast", { detail: "Закладка удалена" })); } catch {}
      }
    });
    pop.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopPropagation(); closePop(); }
    });
    store.pop = pop;
    return pop;
  }

  function positionPop() {
    if (!store.pop || store.pop.hidden || !store.popFor) return;
    const ed = store.editor;
    const item = store.items.find(i => i.id === store.popFor);
    if (!ed || !item) return;
    let rect;
    try { rect = ed.view.coordsAtPos(item.from); } catch { return; }
    const pop = store.pop;
    const pw = pop.offsetWidth || 272, ph = pop.offsetHeight || 170;
    // пузырь слева от строки: правый край — за 18px до начала текста
    let x = rect.left - pw - 18;
    if (x < 8) x = Math.min(rect.right + 18, window.innerWidth - pw - 8);
    x = Math.max(8, x);
    let y = rect.top - 14;
    if (y + ph > window.innerHeight - 8) y = Math.max(8, window.innerHeight - ph - 8);
    pop.style.left = Math.round(x) + "px";
    pop.style.top = Math.round(y) + "px";
  }

  function openPop(id) {
    const item = store.items.find(i => i.id === id);
    if (!item) return;
    if (store.popFor === id) { positionPop(); return; }
    if (store.popFor) closePop();
    const pop = ensurePop();
    store.popFor = id;
    pop.querySelector(".bm-when").textContent = fmtWhen(item.t);
    const ta = pop.querySelector(".bm-note");
    ta.value = item.comment || "";
    pop.hidden = false;
    positionPop();
    requestAnimationFrame(() => {
      positionPop();
      if (store.popFor !== id) return;
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    });
  }

  function closePop(save = true) {
    if (!store.pop || store.pop.hidden) return;
    if (save && store.popFor) {
      const ta = store.pop.querySelector(".bm-note");
      setComment(store.popFor, ta.value.trim());
    }
    const pin = store.popFor && pinFor(store.popFor);
    if (pin) pin.style.visibility = "";
    store.pop.hidden = true;
    store.popFor = null;
  }

  function attach(editor) {
    store.editor = editor;
    const scroller = editor.view.dom.closest(".sheet-scroll") || editor.view.dom.parentElement;
    const overlay = document.createElement("div");
    overlay.className = "bm-overlay";
    overlay.setAttribute("aria-label", "Закладки");
    if (scroller) {

      scroller.insertBefore(overlay, scroller.firstElementChild);
    }
    store.overlay = overlay;
    // ResizeObserver на весь редактор при content-visibility срабатывает на
    // каждый абзац, вошедший в экран, — цикл раскладок на каждый кадр.
    // Вместо него релayout по скроллу (ниже) и по правкам текста.
    window.addEventListener("resize", () => { store.rev++; queueLayout(); }, { passive: true });
    // Абзацы вне экрана не раскладываются (content-visibility): закладки
    // дорисовываются при прокрутке, не чаще раза в 180 мс.
    let lastScrollLayout = 0;
    (editor.view.dom.closest(".scroller") || window).addEventListener("scroll", () => {
      const now = performance.now();
      if (now - lastScrollLayout < 180) return;
      lastScrollLayout = now;
      store.rev++;
      queueLayout();
    }, { passive: true });

    editor.view.dom.addEventListener("click", e => {
      let pos = null;
      try { pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY }); } catch {}
      if (pos == null) return;
      const hit = store.items.find(i => pos.pos >= i.from && pos.pos <= i.to);
      if (hit) { e.preventDefault(); openPop(hit.id); }
    });

    document.addEventListener("pointerdown", e => {
      if (!store.pop || store.pop.hidden) return;
      if (store.pop.contains(e.target)) return;
      if (e.target.closest && e.target.closest(".bm-pin")) return;
      closePop();
    }, true);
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
    for (const entry of store.hosts.values()) entry.el.remove();
    store.hosts.clear();
    store.items = [];
    if (store.overlay) { store.overlay.remove(); store.overlay = null; }
    if (store.pop) { store.pop.remove(); store.pop = null; }
  }

  function makeExtension() {
    return window.TipTapLib.Extension.create({
      name: "bookmark",
      addCommands() {
        return {

          addBookmark: () => ({ editor }) => {
            const { from, to } = editor.state.selection;
            if (from === to) return false;
            const id = addItem(from, to);
            return Boolean(id);
          },
          clearBookmarks: () => () => clearAll()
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
  }

  function serialize() {
    return {
      v: 1,
      items: store.items.map(it => ({ id: it.id, from: it.from, to: it.to, comment: it.comment, text: it.text, t: it.t || 0 }))
    };
  }

  function restore(data) {
    if (!store.editor) {
      store.pendingRestore = data || null;
      return;
    }
    store.items = [];
    store.seq = 0;
    const doc = store.editor.state.doc;
    store.rev++;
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
          store.items.push({
            id: String(raw.id || "bm" + (++store.seq) + "-r"),
            from,
            to,
            t: Number(raw.t) || 0,
            comment: typeof raw.comment === "string" ? raw.comment : "",
            text
          });
        } catch { dropped++; }
      }
      if (dropped) console.info("Закладки: " + dropped + " не восстановлено (текст не сошёлся)");
    }
    queueLayout();
  }

  export const Bookmarks = {
    extension: () => window.TipTapLib ? makeExtension() : null,
    add: (from, to) => addItem(from, to),
    setComment: (id, c) => setComment(id, c),
    remove: id => removeById(id),
    open: id => openPop(id),
    clear: () => clearAll(),
    count: () => store.items.length,
    items: () => store.items.slice(),
    serialize,
    restore,
    relayout: () => queueLayout(),

    onChange: null
  };
