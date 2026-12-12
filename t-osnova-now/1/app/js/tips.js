// Уведомления. Всплывающих подсказок при наведении в приложении нет —
// только короткое сообщение под лентой, когда что-то произошло.

let tip = null;
let hideTimer = 0;

function ensureTip() {
  if (tip) return tip;
  tip = document.createElement("div");
  tip.className = "tip";
  tip.setAttribute("role", "status");
  document.body.appendChild(tip);
  return tip;
}

export function notice(text, ms = 2600) {
  const el = ensureTip();
  clearTimeout(hideTimer);
  el.textContent = text;
  // перезапуск перехода при частых сообщениях
  el.classList.remove("on");
  void el.offsetWidth;
  el.classList.add("on");
  hideTimer = setTimeout(() => el.classList.remove("on"), ms);
}
