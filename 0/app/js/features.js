// ————————————————————————————————————————————————
// features.js — операции над текстом, как в старой версии.
//   • Преобразования (регистр, пробелы, переносы, сортировка, транслит,
//     дубликаты, очистка) — пресеты из presets.js.
//   • Анализ и извлечение: частотный словарь, ссылки, почта, телефоны, даты,
//     числа, буквы и цифры — результат открывается в окне, его можно
//     скопировать или поставить вместо текста.
//   • Найти и заменить: обычный поиск, регулярное выражение, целое слово, регистр.
//   • Сравнение двух текстов: по словам, символам или строкам.
//   • Читаемость: Оборнева, ARI, Кольман–Лиау и другие индексы — в плашке.
// Всё считается на месте, без сети.
// ————————————————————————————————————————————————

import { toast, warnOnce } from "./common.js";
import { ctx } from "./ctx.js";
import { getEditorText, setEditorText } from "./app.js";
import { escapeHtml } from "./text.core.js";
import { PRESETS } from "./presets.js";
import { RU_STOPWORDS } from "./summarize.core.js";
import { createDiff } from "./feature.diff.js";
import { createReadability } from "./feature.readability.js";
import { openModal } from "./modal.js";
import { snapNow } from "./snapshots.js";

const esc = escapeHtml;
const num = n => Number(n).toLocaleString("ru");
const fmt1 = n => (Math.round(n * 10) / 10).toLocaleString("ru");

// ————— Список операций —————

const TRANSFORM_OPS = [
  ["typo", "Типографика"], ["yo", "Ёфикация"], ["noline", "Переносы", "Убрать лишние переносы"],
  ["spaces", "Пробелы", "Убрать лишние пробелы"], ["noempty", "Строки", "Убрать пустые строки"],
  ["nltospace", "Абзацы", "Убрать абзацы"], ["upper", "РЕГИСТР", "Верхний регистр"],
  ["lower", "регистр", "Нижний регистр"], ["title", "Заглавные", "Каждое слово с заглавной"],
  ["sent", "Нормальные", "Заглавные и строчные как в предложениях"], ["sort", "А-Я", "Сортировать строки по алфавиту"],
  ["rsort", "Я-А", "Сортировать строки в обратном порядке"], ["wordline", "На слова", "Каждое слово с новой строки"],
  ["sentline", "На предложения", "Каждое предложение с новой строки"], ["translit-back", "Русифицировать", "Латиницу в кириллицу"],
  ["translit", "Латинизировать", "Кириллицу в латиницу"], ["dedupe", "Без дубликатов", "Убрать дубликаты строк"],
  ["noemoji", "Без эмодзи", "Убрать эмодзи и значки"], ["number", "Нумерация", "Пронумеровать строки"],
  ["reverse", "Обратить строки", "Обратить порядок строк"], ["homo", "Гомоглифы", "Кириллические буквы-двойники в латиницу"],
  ["nohtml", "Без HTML", "Убрать HTML-теги"], ["nomd", "Без Markdown", "Очистить разметку Markdown"],
  ["nopunct", "Без пунктуации", "Убрать знаки препинания"]
];
const EXTRACT_OPS = [
  ["freq", "Частотный словарь"], ["findreplace", "Найти и заменить", "Поиск с заменой"],
  ["diff", "Сравнение текстов"], ["urls", "Ссылки", "Извлечь ссылки"], ["emails", "E-mail", "Извлечь адреса почты"],
  ["phones", "Телефоны", "Извлечь телефоны"], ["dates", "Даты", "Извлечь даты"],
  ["numbers", "Числа", "Извлечь числа"], ["alnum", "Буквы и цифры", "Оставить только буквы и цифры"]
];

// Разметка для шторки «Ещё»: название раздела и пункты в ряд.
export function opsMarkup(cols = "") {
  const btn = ([id, label]) => `<button type="button" class="tray-btn" data-op="${id}">${esc(label)}</button>`;
  return `
    <div class="more-actions${cols ? " " + cols : ""}">${TRANSFORM_OPS.map(btn).join("")}</div>`;
}

export function analysisMarkup() {
  const names = { read: "Читаемость", diff: "Сравнение", findreplace: "Заменить", freq: "Частотность", urls: "Ссылки", emails: "Имейлы", phones: "Телефоны", dates: "Даты", numbers: "Цифры", alnum: "Цифры+буквы" };
  const btn = ([id, label]) => `<button type="button" class="tray-btn" data-op="${id}">${esc(label)}</button>`;
  const list = [["read", names.read], ...EXTRACT_OPS.map(([id]) => [id, names[id] || id])];
  return list.map(btn).join("");
}

// Текст листа построчно: абзацы разделены одним переводом строки, пустой
// абзац — пустой строкой. Это в точности обратное к setEditorText (строка =
// абзац): подать сюда текст с «двойными» разделителями абзацев — и после
// замены между каждой парой абзацев появится лишний пустой.
const flatText = () => ctx.main ? ctx.main.getText({ blockSeparator: "\n" }) : "";

// ————— Преобразования —————

// Выделен фрагмент — преобразуется он, остальной текст и его оформление не
// трогаются. Выделения нет — весь текст (как в старой версии).
async function applyTransform(id) {
  const preset = PRESETS.find(p => p.id === id);
  const ed = ctx.main;
  if (!preset || !ed) return;
  const { from, to } = ed.state.selection;
  if (to > from) {
    const selected = ed.state.doc.textBetween(from, to, "\n");
    const result = preset.fn(selected);
    if (result === selected) return toast("Изменений нет");
    ed.chain().focus().insertContentAt({ from, to }, result.split("\n").map(l => esc(l) || "<br>").join("<br>")).run();
    return toast(`Готово: ${preset.title}`);
  }
  const text = flatText();
  if (!text.trim()) return toast("Текст пуст — нечего преобразовывать");
  const result = preset.fn(text);
  if (result === text) return toast("Изменений нет");
  await snapNow(`операция «${preset.title}»`);
  setEditorText(result);
  toast(`Готово: ${preset.title}`);
}

// ————— Извлечение: окно с результатом —————

function openResult(title, content) {
  const m = openModal(`
    <h3 class="modal-title">${esc(title)}</h3>
    <textarea class="modal-text" readonly spellcheck="false"></textarea>
    <div class="modal-actions">
      <button type="button" class="tray-btn" data-copy>Скопировать</button>
      <button type="button" class="tray-btn primary" data-replace>Заменить текст на листе</button>
    </div>`);
  const area = m.v.querySelector("textarea");
  area.value = content;
  m.v.querySelector("[data-copy]").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(area.value); toast("Скопировано"); }
    catch (err) { warnOnce("clipboard", "Буфер обмена недоступен:", err); toast("Не удалось скопировать"); }
  });
  m.v.querySelector("[data-replace]").addEventListener("click", async () => {
    m.close();
    await snapNow("замена текста результатом извлечения");
    setEditorText(area.value);
    toast("Текст заменён на листе");
  });
}

function openFreq(text) {
  if (!text.trim()) return toast("Текст пуст");
  const words = (text.toLocaleLowerCase("ru").match(/[а-яёa-z0-9]{3,}/gu) || []).filter(w => !RU_STOPWORDS.has(w));
  const counts = new Map();
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
  openModal(`
    <h3 class="modal-title">Частотный словарь</h3>
    ${top.length ? `<div class="freq-list">${top.map(([w, n]) => `<span class="freq-chip">${esc(w)}<b>${n}</b></span>`).join("")}</div>` : `<p class="modal-note">Слова не найдены.</p>`}
    <p class="modal-note">Всего слов: ${num(words.length)} · уникальных: ${num(counts.size)}</p>`);
}

// ————— Найти и заменить —————

function buildRegex(find, { regex, caseSensitive, wholeWord }) {
  if (!find) return null;
  try {
    if (regex) return new RegExp(find, caseSensitive ? "g" : "gi");
    const quoted = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(wholeWord ? `\\b(?:${quoted})\\b` : quoted, caseSensitive ? "g" : "gi");
  } catch { return null; }
}

const CHECK = (id, label, extra = "") => `<label class="check"><input type="checkbox" id="${id}"${extra}><span>${label}</span></label>`;

export function openFindReplace() {
  const m = openModal(`
    <h3 class="modal-title">Найти и заменить</h3>
    <div class="modal-grid">
      <input class="modal-input" id="frFind" type="text" placeholder="Что искать…" spellcheck="false">
      <input class="modal-input" id="frReplace" type="text" placeholder="Чем заменить…" spellcheck="false">
    </div>
    <div class="check-row">
      ${CHECK("frRegex", "Регулярное выражение")}${CHECK("frCase", "Учитывать регистр")}${CHECK("frWord", "Целое слово")}
    </div>
    <div class="modal-foot">
      <span class="modal-count" id="frCount">совпадений: —</span>
      <button type="button" class="tray-btn primary" id="frReplaceAll">Заменить всё</button>
    </div>`);
  const v = m.v, q = sel => v.querySelector(sel);
  const COUNT_CAP = 2e5;
  const updateCount = () => {
    const re = buildRegex(q("#frFind").value, { regex: q("#frRegex").checked, caseSensitive: q("#frCase").checked, wholeWord: q("#frWord").checked });
    if (!re) { q("#frCount").textContent = "совпадений: —"; return; }
    const text = flatText();
    const capped = text.length > COUNT_CAP ? text.slice(0, COUNT_CAP) : text;
    q("#frCount").textContent = `совпадений: ${num((capped.match(re) || []).length)}` + (text.length > COUNT_CAP ? ` · по первым ${num(COUNT_CAP)} знакам` : "");
  };
  ["#frFind", "#frRegex", "#frCase", "#frWord"].forEach(s => q(s).addEventListener("input", updateCount));
  q("#frReplaceAll").addEventListener("click", async () => {
    const re = buildRegex(q("#frFind").value, { regex: q("#frRegex").checked, caseSensitive: q("#frCase").checked, wholeWord: q("#frWord").checked });
    if (!re) return toast("Укажите, что искать — или выражение неверное");
    await snapNow("замена по тексту");
    // без регулярного выражения строка замены — буквальная: $& и $1 в ней не команды
    const sub = q("#frRegex").checked ? q("#frReplace").value : q("#frReplace").value.replace(/\$/g, "$$");
    setEditorText(flatText().replace(re, sub));
    updateCount();
    toast("Замена выполнена");
  });
  q("#frFind").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); q("#frReplaceAll").click(); } });
  q("#frFind").focus();
}

// ————— Сравнение двух текстов —————

const differ = createDiff();
function openDiff() {
  const m = openModal(`
    <h3 class="modal-title">Сравнение текстов</h3>
    <p class="modal-note">Сравниваются два листа: <b>основной</b> слева и <b>план</b> справа.</p>
    <div class="modal-foot">
      <div class="check-row">
        <select class="modal-select" id="diffMode"><option value="words">по словам</option><option value="chars">по символам</option><option value="lines">по строкам</option></select>
        ${CHECK("chkDiffCase", "Игнорировать регистр")}${CHECK("chkDiffSpace", "Игнорировать пробелы")}
      </div>
      <button type="button" class="tray-btn primary" id="btnDiff">Сравнить</button>
    </div>
    <div class="diff-out" id="diffOut" hidden></div>`);
  const v = m.v, q = sel => v.querySelector(sel);
  // текст читается в момент нажатия: пока окно открыто, лист могли править
  q("#btnDiff").addEventListener("click", async () => {
    const a = flatText(), b = ctx.plan ? ctx.plan.getText({ blockSeparator: "\n" }) : "";
    const out = q("#diffOut");
    if (!a.trim() && !b.trim()) return toast("Оба листа пусты — сравнивать не с чем");
    if (!b.trim()) return toast("Второй лист пуст — напишите на нём план");
    if (!a.trim()) return toast("Основной лист пуст — напишите на нём текст");
    out.hidden = false;
    out.innerHTML = `<p class="modal-note">Сравниваю…</p>`;
    try {
      const { parts, added, removed } = await differ.run({
        a, b, mode: q("#diffMode").value,
        ignoreCase: q("#chkDiffCase").checked, ignoreSpace: q("#chkDiffSpace").checked
      });
      const MAX = 3000, shown = Math.min(parts.length, MAX);
      let html = "";
      for (let i = 0; i < shown; i++) {
        const p = parts[i];
        html += p.added ? `<ins>${esc(p.value)}</ins>` : p.removed ? `<del>${esc(p.value)}</del>` : esc(p.value);
      }
      if (parts.length > MAX) html += `<span class="modal-note"> …показаны первые ${num(MAX)} различий</span>`;
      out.innerHTML = `<p class="modal-note">Добавлено: ${num(added)} · Удалено: ${num(removed)}${!added && !removed ? " · тексты совпадают" : ""}</p>` +
        `<div class="diff-text">${html || "Различий нет"}</div>`;
    } catch (err) {
      out.innerHTML = `<p class="modal-note">Ошибка: ${esc(err?.message || err)}</p>`;
    }
  });
}

// ————— Читаемость —————

const readability = createReadability();
const gradeWord = v => v < 7 ? "простой" : v < 10 ? "средний" : v < 13 ? "для старших классов" : "для вуза";
const easeLabel = v => v >= 90 ? "очень лёгкий" : v >= 80 ? "лёгкий" : v >= 70 ? "довольно лёгкий" : v >= 60 ? "стандартный" : v >= 50 ? "несколько сложный" : v >= 30 ? "сложный" : "очень сложный";

// Плашка с индексами: для русского текста — Оборнева, ARI, Кольман–Лиау;
// для латиницы — Флеш, Флеш–Кинкайд, туман Ганнинга, SMOG, ARI.
export async function openReadability() {
  const text = getEditorText();
  if (!text.trim()) return toast("Текст пуст — нечего оценивать");
  const m = openModal(`
    <h3 class="modal-title">Читаемость</h3>
    <p class="modal-note" data-read>Считаю…</p>`);
  const out = m.v.querySelector("[data-read]");
  try {
    const r = await readability.run(text);
    const ru = r.script === "cyrillic";
    const metrics = ru ? [
      ["Лёгкость", fmt1(r.obornevaEase), `Индекс Оборневой (Флеш для русского): чем больше, тем проще — ${easeLabel(r.obornevaEase)}`],
      ["Класс", `${fmt1(r.automatedReadabilityIndex)} кл.`, `ARI: класс по средней длине слов и предложений — ${gradeWord(r.automatedReadabilityIndex)}`],
      ["Кольман–Лиау", `${fmt1(r.colemanLiauIndex)} кл.`, `Буквенный индекс: класс по средней длине слов — ${gradeWord(r.colemanLiauIndex)}`]
    ] : [
      ["Лёгкость", fmt1(r.fleschReadingEase), `Индекс Флеша: чем больше, тем проще — ${easeLabel(r.fleschReadingEase)}`],
      ["Школа", `${fmt1(r.fleschKincaidGrade)} кл.`, `Флеша–Кинкайда: лет учёбы нужно для понимания — ${gradeWord(r.fleschKincaidGrade)}`],
      ["Туман", `${fmt1(r.gunningFog)} кл.`, `Индекс тумана Ганнинга — ${gradeWord(r.gunningFog)}`],
      ["Сложные слова", `${fmt1(r.smogIndex)} кл.`, `SMOG: класс по доле многосложных слов — ${gradeWord(r.smogIndex)}`],
      ["Длина", `${fmt1(r.automatedReadabilityIndex)} кл.`, `ARI: класс по средней длине слов и предложений — ${gradeWord(r.automatedReadabilityIndex)}`]
    ];
    out.outerHTML = `
      <div class="rl-plate">
        ${metrics.map(([name, value, note]) => `<div class="rl-row"><span class="rl-name">${name}</span><span class="rl-value">${value}</span><span class="rl-note">${note}</span></div>`).join("")}
        <p class="rl-stats">Слов: ${num(r.words)} · предложений: ${num(r.sentences)} · слогов: ${num(r.syllables)} · слов в предложении: ${fmt1(r.words / r.sentences)} · слогов в слове: ${fmt1(r.syllables / r.words)} · чтения около ${Math.max(1, Math.round(r.readingTimeSeconds / 60))} мин</p>
      </div>`;
  } catch (err) {
    out.textContent = "Ошибка: " + (err?.message || err);
  }
}

// ————— Единый вход —————

export function runOp(id) {
  if (id === "read") return openReadability();
  if (id === "findreplace") return openFindReplace();
  if (id === "diff") return openDiff();
  const text = flatText();
  if (id === "freq") return openFreq(text);
  const preset = PRESETS.find(p => p.id === id);
  if (!preset) return;
  if (TRANSFORM_OPS.some(o => o[0] === id)) return applyTransform(id);
  if (!text.trim()) return toast("Текст пуст — нечего извлекать");
  const result = preset.fn(text);
  openResult(EXTRACT_OPS.find(o => o[0] === id)?.[1] || preset.title, result || "Ничего не найдено");
}

// ————— Справка «Управление»: действующие клавиши приложения —————

export function openHelp() {
  // группы и названия клавиш — как в старой версии
  const groups = [
    ["Лист", [
      ["Записать лист в архив", "Контроль+ы"],
      ["Найти и заменить", "Контроль+р"],
      ["Отменить", "Контроль+я"],
      ["Вернуть", "Контроль+н или Контроль+Шифт+я"],
      ["В конструкторе документов «Контроль+ы» записывает набор реквизитов", "примечание"]
    ]],
    ["Кегль", [
      ["Кегль больше", "Контроль +"],
      ["Кегль меньше", "Контроль −"]
    ]],
    ["Текст", [
      ["Вставка с разметкой Markdown", "Контроль+В"],
      ["Вставка без всякого форматирования", "Контроль+Шифт+М"],
      ["Полужирный", "Контроль+и"],
      ["Курсивный", "Контроль+л"],
      ["Подчёркнутый", "Контроль+г"],
      ["К следующей закладке, по кругу", "Контроль + Закладка"]
    ]],
    ["Разметка", [
      ["Абзац", "Контроль+0"],
      ["Следующий абзац, первая строка", "Контроль+↓"],
      ["Начало абзаца, если каретка не в начале", "Контроль+↑"],
      ["Подзаголовок верхний", "Контроль+1"],
      ["Подзаголовок нижний", "Контроль+2"],
      ["Конец заголовка", "Ввод в заголовке начинает абзац"]
    ]],
    ["Акценты", [
      ["Поставить или снять на выделении", "Ф-1"],
      ["Снять все", "Ф-3"]
    ]],
    ["Экран", [
      ["Экран под полосами (отойти)", "Ф-10"],
      ["Закрыть шторку или окно", "Эскейп"]
    ]]
  ];
  const table = groups.map(([cap, rows]) =>
    `<thead><tr><th colspan="2">${esc(cap)}</th></tr></thead><tbody>` +
    rows.filter(r => r[1] !== "примечание").map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("") +
    (rows.some(r => r[1] === "примечание") ? `<tr class="help-note"><td colspan="2">В конструкторе документов «Контроль+ы» записывает набор реквизитов, а не лист.</td></tr>` : "") +
    `</tbody>`).join("");
  openModal(`
    <h3 class="modal-title">Управление</h3>
    <table class="help-table">${table}</table>`);
}


