// ————————————————————————————————————————————————
// modal.js — диалоговое окно поверх всего (плашка по центру).
// Открывается, закрывается по клику вне и по Esc, держит фокус внутри
// и возвращает его туда, откуда открылось.
// ————————————————————————————————————————————————

let open = null;   // текущий диалог: одновременно открыт один

const focusables = root => [...root.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")]
  .filter(el => !el.disabled && el.hidden !== true && el.offsetParent !== null);

export function openModal(inner) {
  if (open) open.close();
  const trigger = document.activeElement;
  const v = document.createElement("div");
  v.className = "veil modal-veil";
  v.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${inner}</div>`;
  document.body.appendChild(v);
  // каретка за вуалью не мигает: стекло под диалогом остаётся статичным
  window.dispatchEvent(new Event("caret:refresh"));

  const onKey = e => {
    if (e.key === "Escape") { e.stopPropagation(); close(); return; }
    if (e.key !== "Tab") return;
    const list = focusables(v);
    if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1];
    // фокус не уходит из диалога: за последним полем — снова первое
    if (!v.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  const close = () => {
    if (!open || open.v !== v) return;
    open = null;
    document.removeEventListener("keydown", onKey, true);
    v.classList.add("gone");
    setTimeout(() => v.remove(), 560);
    if (trigger && trigger.isConnected && typeof trigger.focus === "function") trigger.focus();
  };
  v.addEventListener("pointerdown", e => { if (e.target === v) close(); });
  v.addEventListener("click", e => { if (e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", onKey, true);
  open = { v, close };
  const first = focusables(v)[0];
  (first || v.querySelector(".modal-card")).focus();
  return open;
}

