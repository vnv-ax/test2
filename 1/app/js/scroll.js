// — Мягкая прокрутка: колесо не прыгает на весь шаг, а тянет страницу
// за собой с затуханием. Клавиши, ползунок и переходы курсора двигают
// прокрутку нативно — как только позиция разошлась с нашей, цепляемся за неё.

const EASE = 0.18;   // доля оставшегося пути за кадр

// С какого объёма лист считается тяжёлым: для фокуса в конец не прыгать.
// nodeSize — готовое число узлов документа.
const HEAVY_NODE_SIZE = 60000;
export const heavyDoc = ed => !!ed && ed.state.doc.nodeSize > HEAVY_NODE_SIZE;

export function softScroll(scroller) {
  if (!scroller) return;

  let target = scroller.scrollTop;
  let cur = target;
  let raf = 0;

  const maxTop = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);

  function step() {
    raf = 0;
    const d = target - cur;
    if (Math.abs(d) < 0.5) {
      cur = target;
      scroller.scrollTop = cur;
      return;
    }
    cur += d * EASE;
    scroller.scrollTop = cur;
    raf = requestAnimationFrame(step);
  }

  scroller.addEventListener("wheel", e => {
    if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    if (e.target.closest(".tray, .veil, .drop")) return;
    const max = maxTop();
    if (max <= 0) return;

    let d = e.deltaY;
    if (e.deltaMode === 1) d *= 16;
    else if (e.deltaMode === 2) d *= scroller.clientHeight;

    // у кромки отдаём колесо браузеру: родная пружина оттягивает лист
    // и отпускает, как в старой версии
    if ((scroller.scrollTop <= 0 && d < 0) || (scroller.scrollTop >= max && d > 0)) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      target = cur = scroller.scrollTop;
      return;
    }
    e.preventDefault();
    const base = raf ? target : scroller.scrollTop;
    target = Math.max(0, Math.min(max, base + d));
    cur = scroller.scrollTop;
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: false });

  // Прокрутка не нами — догоняем её без инерции.
  scroller.addEventListener("scroll", () => {
    if (Math.abs(scroller.scrollTop - cur) > 1.5) {
      target = cur = scroller.scrollTop;
    }
  }, { passive: true });
}
