// — Наведение на меню: скобы по углам кнопки.
// Залики нет. Поверх всех меню едет одна рамма из четырёх уголков: она
// встаёт ровно на кнопку, и уголки влетают по одному — рамка собирается,
// а не проявляется. Слой один на всё приложение: пунктов меную много,
// а скоба нужна одна, и она не мешает ни ленте, ни шторкам, ни модальным
// окнам. Цвет уголков — акцент темы (см. .hover-corners в style.css).

// Те же кнопки, что были в заливке: лента, шторки, ящик, модалки.
const MENU = ".rb-word, .tray-btn:not(.primary), .arch-row, .di, .modal-pick";

export function cornerHover() {
  if (document.querySelector(".hover-corners")) return;

  const box = document.createElement("div");
  box.className = "hover-corners";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = "<i></i><i></i><i></i><i></i>";
  document.body.appendChild(box);

  let cur = null;

  const place = el => {
    const r = el.getBoundingClientRect();
    box.style.width = r.width + "px";
    box.style.height = r.height + "px";
    box.style.transform = `translate3d(${Math.round(r.left)}px, ${Math.round(r.top)}px, 0)`;
  };

  function show(el) {
    const same = cur === el;
    cur = el;
    place(el);
    if (same) return;
    // чтобы уголки влетели заново, скобу гасим и в следующем кадре зажигаем
    box.classList.remove("on");
    requestAnimationFrame(() => { if (cur === el) box.classList.add("on"); });
  }

  const hide = () => { cur = null; box.classList.remove("on"); };

  document.addEventListener("mouseover", e => {
    const el = e.target.closest && e.target.closest(MENU);
    if (el) show(el); else hide();          // ушли с меню — скоба уезжает
  });
  document.addEventListener("mouseleave", hide);
  window.addEventListener("resize", hide);
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("keydown", hide, true);
  // шторки и лента крутятся сами: после прокрутки рамка была бы не там
  window.addEventListener("scroll", hide, true);
}