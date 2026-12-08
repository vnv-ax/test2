// ————————————————————————————————————————————————
// gost.js — вход в конструктор документов по ГОСТ Р 7.0.97-2025.
// Открывается из «Ещё» → Действия → «Подготовка документа»: листы уходят
// вниз, а сверху, прямо под лентой, въезжает конструктор. В нём набирают
// реквизиты и блоки документа, смотрят лист, проверяют требования стандарта
// и выгружают .docx. Всё считается на месте, без сети.
// Сам конструктор — gost.studio.js и его модули, перенесённые из старой версии.
// ————————————————————————————————————————————————

let loading = null;   // незавершённая загрузка: повторный клик не открывает второй раз

export function openGost() {
  if (loading) return loading;
  const app = document.getElementById("app");
  app.classList.add("gost-open");          // листы уходят вниз
  loading = import("./gost.studio.js")
    .then(m => m.openGostStudio({ source: "#editor" }))   // текст основного листа — исходник блоков
    .catch(async err => {
      app.classList.remove("gost-open");
      (await import("./common.js")).warnOnce("gost", "Конструктор не загрузился:", err);
    })
    .finally(() => { loading = null; });
  return loading;
}
