/* =====================================================================
   quiet.js — поведение тихого редактора
   Хром исчезает, когда вы пишете. Инструмент всплывает над выделением.
   Панель зовётся — и тут же уходит.
   ===================================================================== */
(function () {
  "use strict";

  const app = document.getElementById("app");
  if (!app) return;
  const editor = document.getElementById("editor");
  const bubble = document.getElementById("bubble");
  const backdrop = document.getElementById("sbBackdrop");
  const pinClose = document.getElementById("pinClose");

  const reduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ----------------------------------------------------------------- writing */
  let editorFocused = false;
  let bubbleOpen = false;
  let writing = false;

  function syncWriting() {
    const next = editorFocused || bubbleOpen;
    if (next === writing) return;
    writing = next;
    app.classList.toggle("writing", writing);
    if (!writing) setPeek(false);
  }

  if (editor) {
    editor.addEventListener("focusin", () => { editorFocused = true; syncWriting(); });
    editor.addEventListener("focusout", () => { editorFocused = false; syncWriting(); });
    // печатаете — гасим подглядывание верхней полосы
    editor.addEventListener("keydown", () => { if (writing) setPeek(false); });
  }

  /* ----------------------------------------------------------------- peek */
  let peekTimer = null;
  function setPeek(on) {
    if (reduced) { app.classList.remove("peek"); return; }
    app.classList.toggle("peek", !!on);
  }
  function schedulePeekOff(ms) {
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => setPeek(false), ms);
  }
  window.addEventListener("mousemove", (e) => {
    if (!writing) { setPeek(false); return; }
    if (e.clientY < 70) { setPeek(true); schedulePeekOff(2000); }
    else { schedulePeekOff(420); }
  }, { passive: true });

  /* ----------------------------------------------------------------- bubble */
  let hideTimer = null;
  function inEditor(node) {
    return editor && editor.contains(node);
  }
  function updateBubble() {
    if (!bubble) return;
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { hideBubble(); return; }
    const range = sel.getRangeAt(0);
    if (!inEditor(range.commonAncestorContainer)) { hideBubble(); return; }
    const rect = range.getBoundingClientRect();
    if (rect.width < 2 && rect.height < 2) { hideBubble(); return; }
    showBubble(rect);
  }
  function showBubble(rect) {
    clearTimeout(hideTimer);
    bubble.hidden = false;
    bubbleOpen = true;
    syncWriting();
    // дадим кадру на layout, потом меряем
    requestAnimationFrame(() => {
      const bw = bubble.offsetWidth;
      const bh = bubble.offsetHeight;
      let x = rect.left + rect.width / 2;
      const half = bw / 2 + 10;
      x = Math.max(half + 4, Math.min(window.innerWidth - half - 4, x));
      let top = rect.top - bh - 14;
      if (top < 8) { bubble.classList.add("below"); top = rect.bottom + 14; }
      else { bubble.classList.remove("below"); }
      bubble.style.left = x + "px";
      bubble.style.top = Math.max(8, top) + "px";
    });
  }
  function hideBubble() {
    if (!bubble || !bubbleOpen) return;
    // небольшая пауза, чтобы клик по кнопке пузыря успел сработать
    hideTimer = setTimeout(() => {
      bubble.hidden = true;
      bubbleOpen = false;
      bubble.style.left = "";
      bubble.style.top = "";
      syncWriting();
    }, 60);
  }
  if (bubble) {
    // не даём выделению схлопнуться при работе с инструментом
    bubble.addEventListener("mousedown", (e) => {
      if (e.target.closest("textarea, input")) return;
      e.preventDefault();
    });
    bubble.addEventListener("mouseup", (e) => { e.preventDefault(); });
    // отменим отложенное скрытие, если мышь вернулась на пузырь
    bubble.addEventListener("mouseenter", () => clearTimeout(hideTimer));
  }
  document.addEventListener("selectionchange", updateBubble);
  window.addEventListener("scroll", updateBubble, { passive: true, capture: true });
  window.addEventListener("resize", updateBubble);

  /* ----------------------------------------------------------------- side sheet */
  function sheetOpen() {
    return !app.classList.contains("side-hidden") || app.classList.contains("side-open");
  }
  function syncBackdrop() {
    if (backdrop) backdrop.hidden = !sheetOpen();
  }
  function closeSheet() {
    app.classList.add("side-hidden");
    app.classList.remove("side-open");
    try { localStorage.setItem("cabinet-side", "hidden"); } catch {}
    syncBackdrop();
  }
  function openSheet() {
    app.classList.remove("side-hidden");
    try { localStorage.setItem("cabinet-side", "shown"); } catch {}
    syncBackdrop();
  }
  function toggleSheet() { sheetOpen() ? closeSheet() : openSheet(); }

  if (backdrop) backdrop.addEventListener("click", closeSheet);
  if (pinClose) pinClose.addEventListener("click", closeSheet);

  // следим за классами app: синхронизируем затемнение
  const mo = new MutationObserver(syncBackdrop);
  mo.observe(app, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("roomchange", syncBackdrop);
  syncBackdrop();

  // при первом появлении панели — выберем первый раздел, чтобы лист не был пуст
  let prevOpen = sheetOpen();
  const mo2 = new MutationObserver(() => {
    const o = sheetOpen();
    if (o && !prevOpen && !app.classList.contains("margin-open")) {
      const firstPin = document.querySelector(".pin[data-slip]");
      if (firstPin) firstPin.click();
    }
    prevOpen = o;
  });
  mo2.observe(app, { attributes: true, attributeFilter: ["class"] });

  /* ----------------------------------------------------------------- keys */
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey && (e.key === "\\" || e.code === "Backslash")) {
      e.preventDefault();
      toggleSheet();
      return;
    }
    if (e.key === "Escape") {
      if (sheetOpen() && !e.target.closest(".modal-card, .pop, .bm-pop")) {
        closeSheet();
      }
    }
  });

  /* ----------------------------------------------------------------- притушить скролл-полосы на листе, когда пишете — чисто визуально */
  // (оставляем как есть; CSS уже делает тихие полосы)

  // начальная синхронизация
  syncWriting();
})();
