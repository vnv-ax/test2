

import { createReadability } from "./feature.readability.js";

import { createDiff } from "./feature.diff.js";

import { createExporter } from "./feature.export.js";

import { summarize, RU_STOPWORDS } from "./summarize.core.js";

import { toast, closePops, warnOnce, lsGet, lsSet, lsDel, roomName, showTab } from "./common.js";

import { getEditorText, getEditorJson, setEditorText, setEditorJson, applyTextOp, flushDraft } from "./editor.js";
import { HandMarks } from "./handmarks.js";
import { Bookmarks } from "./bookmarks.js";

import { kvGetString, kvSet } from "./storage.js";

import { PRESETS as PRESETS_MAP } from "./presets.js";



import { escapeHtml } from "./text.core.js";

const $ = id => document.getElementById(id);

const PRESET_FN = id => {
  const preset = PRESETS_MAP.find(p => p.id === id);
  return preset ? preset.fn : undefined;
};

const esc = escapeHtml;

const OPS = [ {
  label: "Типографика",
  id: "typo",
  cat: 1
}, {
  label: "Ёфикация",
  id: "yo",
  cat: 1
}, {
  label: "Переносы",
  id: "noline",
  tip: "Убрать лишние переносы",
  cat: 1
}, {
  label: "Пробелы",
  id: "spaces",
  tip: "Убрать лишние пробелы",
  cat: 1
}, {
  label: "Строки",
  id: "noempty",
  tip: "Убрать пустые строки",
  cat: 1
}, {
  label: "Абзацы",
  id: "nltospace",
  tip: "Убрать абзацы",
  cat: 1
}, {
  label: "РЕГИСТР",
  id: "upper",
  tip: "Верхний регистр",
  cat: 1
}, {
  label: "регистр",
  id: "lower",
  tip: "Нижний регистр",
  cat: 1
}, {
  label: "Заглавные",
  id: "title",
  tip: "Каждое слово с заглавной",
  cat: 1
}, {
  label: "Нормальные",
  id: "sent",
  tip: "Заглавные и строчные как в предложениях",
  cat: 1
}, {
  label: "А-Я",
  id: "sort",
  tip: "Сортировать строки в алфавитном порядке",
  cat: 1
}, {
  label: "Я-А",
  id: "rsort",
  tip: "Сортировать строки в обратном порядке",
  cat: 1
}, {
  label: "На слова",
  id: "wordline",
  tip: "Каждое слово с новой строки",
  cat: 1
}, {
  label: "На предложения",
  id: "sentline",
  tip: "Каждое предложение с новой строки",
  cat: 1
}, {
  label: "Русифицировать",
  id: "translit-back",
  tip: "Латиницу в кириллицу",
  cat: 1
}, {
  label: "Латинизировать",
  id: "translit",
  tip: "Кириллицу в латиницу",
  cat: 1
}, {
  label: "Без дубликатов",
  id: "dedupe",
  tip: "Убрать дубликаты строк",
  cat: 1
}, {
  label: "Без эмодзи",
  id: "noemoji",
  tip: "Убрать эмодзи и значки",
  cat: 1
}, {
  label: "Нумерация",
  id: "number",
  tip: "Нумеровать строки",
  cat: 1
}, {
  label: "Обратить строки",
  id: "reverse",
  tip: "Обратить порядок строк",
  cat: 1
}, {
  label: "Гомоглифы",
  id: "homo",
  tip: "Кириллические буквы-двойники в латиницу",
  cat: 1
}, {
  label: "Без HTML",
  id: "nohtml",
  tip: "Убрать HTML-теги",
  cat: 1
}, {
  label: "Без Markdown",
  id: "nomd",
  tip: "Очистить разметку Markdown",
  cat: 1
}, {
  label: "Без пунктуации",
  id: "nopunct",
  tip: "Убрать знаки препинания",
  cat: 1
}, {
  label: "Частотный словарь",
  id: "freq",
  cat: 2
}, {
  label: "Краткий пересказ",
  id: "summarize",
  tip: "Выделить главные предложения",
  cat: 2
}, {
  label: "Сравнение текстов",
  id: "diff",
  cat: 2
}, {
  label: "Найти и заменить",
  id: "findreplace",
  tip: "Поиск с заменой в отдельном окне",
  cat: 2
}, {
  label: "Ссылки",
  id: "urls",
  tip: "Извлечь ссылки",
  cat: 2
}, {
  label: "E-mail",
  id: "emails",
  tip: "Извлечь адреса почты",
  cat: 2
}, {
  label: "Телефоны",
  id: "phones",
  tip: "Извлечь телефоны",
  cat: 2
}, {
  label: "Даты",
  id: "dates",
  tip: "Извлечь даты",
  cat: 2
}, {
  label: "Числа",
  id: "numbers",
  tip: "Извлечь числа",
  cat: 2
}, {
  label: "Буквы и цифры",
  id: "alnum",
  tip: "Оставить только буквы и цифры",
  cat: 2
} ];

const opsMenu = $("opsMenu");

function buildOpsMenu() {
  const cat1 = OPS.filter(o => o.cat === 1);
  const cat2 = OPS.filter(o => o.cat === 2);
  $("opsList").innerHTML = `<p class="pop-label">Преобразования</p>` + cat1.map(o => `<button type="button" class="pop-item" data-op="${o.id}" ${o.tip ? `data-tip="${o.tip}"` : ""}>${o.label}</button>`).join("") + `<p class="pop-label pop-label-mt">Анализ и извлечение</p>` + cat2.map(o => `<button type="button" class="pop-item" data-op="${o.id}" ${o.tip ? `data-tip="${o.tip}"` : ""}>${o.label}</button>`).join("");
}

buildOpsMenu();

opsMenu.addEventListener("click", e => {
  const item = e.target.closest(".pop-item");
  if (!item) return;
  const action = item.dataset.action;
  if (action === "exit") {
    closePops();
    flushDraft();
    saveDocQuiet();
    const wv = window.chrome?.webview;
    if (wv) wv.postMessage({ cmd: "exit" });
    else window.close();
    return;
  }
  if (action === "savedoc") {
    closePops();
    saveDocAsFile();
    return;
  }
  if (action === "print") {
    closePops();
    window.print();
    return;
  }
  if (action === "export") {
    const formats = $("exportFormats");
    formats.hidden = !formats.hidden;
    return;
  }
  if (action === "snaps") {
    closePops();
    openSnapsModal();
    return;
  }
  if (action === "controls") {
    closePops();
    openControlsModal();
    return;
  }
  if (item.dataset.format) {
    closePops();
    $("exportFormats").hidden = true;
    const format = item.dataset.format;
    const doc = {
      text: getEditorText(),
      json: getEditorJson()
    };
    if (!doc.text.trim()) return toast("Текст пуст — нечего экспортировать");
    item.disabled = true;
    exporter.run(doc, format).then(() => {
      toast(`Скачан файл ${format.toUpperCase()} ✓`);
      item.disabled = false;
    }).catch(err => {
      toast("Экспорт не удался: " + err.message);
      item.disabled = false;
    });
    return;
  }
  const op = OPS.find(o => o.id === item.dataset.op);
  if (!op) return;
  closePops();
  if (op.cat === 1) {
    snapNow(`операция «${op.label}»`);
    applyTextOp(op.id);
  } else {
    runWindowOp(op);
  }
});

function openControlsModal() {
  const rows = [ [ "Сохранить", "Контроль+ы" ], [ "Отменить", "Контроль+я" ], [ "Вернуть", "Контроль+н" ], [ "Кегль больше", "Контроль +" ], [ "Кегль меньше", "Контроль −" ], [ "Полужирный", "Контроль+и" ], [ "Курсивный", "Контроль+л" ], [ "Подчёркнутый", "Контроль+г" ], [ "Выделение маркером", "Контроль+↑" ], [ "Снять маркер", "Контроль+↓" ], [ "Абзац", "Контроль+0" ], [ "Подзаголовок верхний", "Контроль+1" ], [ "Подзаголовок нижний", "Контроль+2" ], [ "Редакторская метка", "Левый альтернативный+выделение текста" ], [ "Снять редакторскую метку", "Левый альтернативный+выделение текста" ] ];
  openModal("Управление", `\n    <table class="controls-table">\n      ${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}\n    </table>`);
}


const overlay = $("modalOverlay");
let lastModalTrigger = null;

function modalFocusables() {
  return [ ...overlay.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])") ].filter(el => !el.disabled && el.hidden !== true && el.offsetParent !== null);
}

overlay.addEventListener("keydown", e => {
  if (e.key !== "Tab") return;
  const list = modalFocusables();
  if (!list.length) {
    e.preventDefault();
    return;
  }
  const first = list[0];
  const last = list[list.length - 1];
  if (!overlay.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
    return;
  }
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
});

function openModal(title, bodyHTML) {
  lastModalTrigger = document.activeElement;
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = bodyHTML;
  overlay.hidden = false;
  document.body.style.overflow = "hidden";
  const first = modalFocusables()[0];
  if (first) first.focus(); else overlay.querySelector(".modal-card").focus();
}

function closeModal() {
  overlay.hidden = true;
  document.body.style.overflow = "";
  $("modalBody").innerHTML = "";
  const t = lastModalTrigger;
  lastModalTrigger = null;
  if (t && t.isConnected && typeof t.focus === "function") t.focus();
}

overlay.addEventListener("click", e => {
  if (e.target === overlay) closeModal();
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !overlay.hidden) closeModal();
});

function setEditorFromModal(text) {
  if (text !== undefined) setEditorText(text || "");
  closeModal();
}

function runWindowOp(op) {
  const text = getEditorText();
  if (op.id === "diff") return openDiffModal();
  if (op.id === "freq") return openFreqModal(text);
  if (op.id === "findreplace") return openFindReplaceModal();
  if (op.id === "summarize") return openSummarizeModal();
  if (op.id === "alnum") {
    openResultModal(op.label, text ? PRESET_FN("alnum")(text) || "—" : "");
    return;
  }
  const fn = PRESET_FN(op.id);
  if (!fn) return;
  if (!text.trim()) return toast("Текст пуст — нечего извлекать");
  openResultModal(op.label, fn(text) || "Ничего не найдено");
}

function openResultModal(title, content) {
  openModal(title, `\n    <textarea class="modal-text" readonly>${esc(content)}</textarea>\n    <div class="row-between mt-9">\n      <button type="button" class="btn btn-ghost" id="modalCopy">Скопировать</button>\n      <button type="button" class="btn btn-primary" id="modalReplace">Заменить текст в редакторе</button>\n    </div>`);
  $("modalCopy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("modalBody .modal-text").value);
      toast("Скопировано ✓");
    } catch (err) {
      warnOnce("clipboard", "Буфер обмена недоступен:", err);
      toast("Не удалось скопировать — браузер запретил доступ к буферу");
    }
  });
  $("modalReplace").addEventListener("click", () => {
    setEditorFromModal($("modalBody .modal-text").value);
    toast("Текст заменён в редакторе");
  });
}

function openFreqModal(text) {
  if (!text.trim()) return toast("Текст пуст");
  const words = (text.toLocaleLowerCase("ru").match(/[а-яёa-z0-9]{3,}/gu) || []).filter(w => !RU_STOPWORDS.has(w));
  const counts = new Map;
  for (const w of words) counts.set(w, (counts.get(w) || 0) + 1);
  const top = [ ...counts.entries() ].sort((a, b) => b[1] - a[1]).slice(0, 30);
  openModal("Частотный словарь", `\n    ${top.length ? `<div class="freq-list">${top.map(([w, n]) => `<span class="freq-chip">${esc(w)}<b>${n}</b></span>`).join("")}</div>` : `<p class="card-note">Слова не найдены.</p>`}\n    <p class="card-note mt-9">Всего слов: ${words.length.toLocaleString("ru")} · уникальных: ${counts.size.toLocaleString("ru")}</p>`);
}

function openDiffModal() {
  openModal("Сравнение текстов", `\n    <div class="diff-grid">\n      <div><p class="pop-label">Версия A</p><textarea id="diffA" class="modal-area" placeholder="Первая версия…"></textarea></div>\n      <div><p class="pop-label">Версия B</p><textarea id="diffB" class="modal-area" placeholder="Вторая версия…"></textarea></div>\n    </div>\n    <div class="row-between my-9">\n      <div class="check-row m-0">\n        <label class="check"><span class="sub-note">Режим:</span>\n          <select id="diffMode" class="select">\n            <option value="words">по словам</option>\n            <option value="chars">по символам</option>\n            <option value="lines">по строкам</option>\n          </select>\n        </label>\n        <label class="check"><input type="checkbox" id="chkDiffCase"><span class="box" aria-hidden="true"></span><span>Игнорировать регистр</span></label>\n        <label class="check"><input type="checkbox" id="chkDiffSpace"><span class="box" aria-hidden="true"></span><span>Игнорировать пробелы</span></label>\n      </div>\n      <button type="button" class="btn btn-primary" id="btnDiff">Сравнить</button>\n    </div>\n    <div id="diffOut" class="diff-out" hidden></div>`);
  $("diffA").value = getEditorText();
  const differ = createDiff();
  $("btnDiff").addEventListener("click", async () => {
    const a = $("diffA").value, b = $("diffB").value;
    const out = $("diffOut");
    if (!a.trim() && !b.trim()) return toast("Заполните хотя бы одно поле");
    out.hidden = false;
    out.innerHTML = `<span class="card-note">Сравниваю…</span>`;
    try {
      const {parts: parts, added: added, removed: removed} = await differ.run({
        a: a,
        b: b,
        mode: $("diffMode").value,
        ignoreCase: $("chkDiffCase").checked,
        ignoreSpace: $("chkDiffSpace").checked
      });
      const MAX = 3e3;
      const n = Math.min(parts.length, MAX);
      let html = "";
      for (let i = 0; i < n; i++) {
        const p = parts[i];
        html += p.added ? `<ins>${esc(p.value)}</ins>` : p.removed ? `<del>${esc(p.value)}</del>` : esc(p.value);
      }
      if (parts.length > MAX) html += `<span class="card-note"> …показаны первые ${MAX} различий</span>`;
      out.innerHTML = `<p class="card-note diff-stats">Добавлено: ${added.toLocaleString("ru")} · Удалено: ${removed.toLocaleString("ru")}${!added && !removed ? " · тексты совпадают" : ""}</p>` + `<div class="diff-text">${html || "<span class='card-note'>Различий нет</span>"}</div>`;
    } catch (e) {
      out.innerHTML = `<span class="card-note">Ошибка: ${e.message}</span>`;
    }
  });
}

function openFindReplaceModal() {
  openModal("Найти и заменить", `\n    <div class="replace-grid">\n      <input id="frFind" type="text" placeholder="Что искать…">\n      <input id="frReplace" type="text" placeholder="Чем заменить…">\n    </div>\n    <div class="check-row">\n      <label class="check"><input type="checkbox" id="frRegex"><span class="box" aria-hidden="true"></span><span>Регулярное выражение</span></label>\n      <label class="check"><input type="checkbox" id="frCase"><span class="box" aria-hidden="true"></span><span>Учитывать регистр</span></label>\n      <label class="check"><input type="checkbox" id="frWord"><span class="box" aria-hidden="true"></span><span>Целое слово</span></label>\n    </div>\n    <div class="row-between mt-9">\n      <span class="card-note" id="frCount">совпадений: —</span>\n      <button type="button" class="btn btn-primary" id="frReplaceAll">Заменить всё</button>\n    </div>`);
  const body = $("modalBody");
  const buildRegex = () => {
    const find = body.querySelector("#frFind").value;
    if (!find) return null;
    try {
      if (body.querySelector("#frRegex").checked) return new RegExp(find, body.querySelector("#frCase").checked ? "g" : "gi");
      const escRe = find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const wrapped = body.querySelector("#frWord").checked ? `\\b(?:${escRe})\\b` : escRe;
      return new RegExp(wrapped, body.querySelector("#frCase").checked ? "g" : "gi");
    } catch {
      toast("Неверное регулярное выражение");
      return null;
    }
  };
  const COUNT_CAP = 2e5;
  const updateCount = () => {
    const re = buildRegex();
    const el = body.querySelector("#frCount");
    if (!re) {
      el.textContent = "совпадений: —";
      return;
    }
    const text = getEditorText();
    const capped = text.length > COUNT_CAP ? text.slice(0, COUNT_CAP) : text;
    const n = (capped.match(re) || []).length;
    el.textContent = `совпадений: ${n.toLocaleString("ru")}` + (text.length > COUNT_CAP ? ` · счёт по первым ${COUNT_CAP.toLocaleString("ru")} знаков` : "");
  };
  [ "frFind", "frRegex", "frCase", "frWord" ].forEach(id => body.querySelector(`#${id}`).addEventListener("input", updateCount));
  body.querySelector("#frRegex").addEventListener("change", updateCount);
  body.querySelector("#frCase").addEventListener("change", updateCount);
  body.querySelector("#frWord").addEventListener("change", updateCount);
  body.querySelector("#frFind").focus();
  body.querySelector("#frReplaceAll").addEventListener("click", () => {
    const re = buildRegex();
    if (!re) return toast("Укажите, что искать");
    const text = getEditorText();
    const replaced = text.replace(re, body.querySelector("#frReplace").value);
    snapNow("замена по тексту");
    setEditorText(replaced);
    updateCount();
    toast("Замена выполнена");
  });
}

function openSummarizeModal() {
  const text = getEditorText();
  if (!text.trim()) return toast("Текст пуст — пересказывать нечего");
  openModal("Краткий пересказ", `\n    <label class="check sum-range"><span class="sub-note">Объём: <b id="sumPct">30</b>% предложений</span>\n      <input type="range" id="sumPercent" min="10" max="60" step="5" value="30">\n    </label>\n    <div id="sumOut" class="sum-out"></div>\n    <div class="row-between mt-9">\n      <button type="button" class="btn btn-ghost" id="sumCopy">Скопировать</button>\n      <button type="button" class="btn btn-primary" id="sumReplace">Заменить текст в редакторе</button>\n    </div>`);
  let current = null;
  const render = pct => {
    const r = summarize(text, {
      percent: pct
    });
    $("sumPct").textContent = String(pct);
    $("sumOut").innerHTML = r.sentences.length ? `<ul class="sum-list">${r.sentences.map(s => `<li>${esc(s)}</li>`).join("")}</ul>` + (r.keywords.length ? `<p class="card-note">Ключевые слова: ${r.keywords.map(k => esc(k.word)).join(", ")}</p>` : "") : `<p class="card-note">Предложений не найдено.</p>`;
    current = r;
    return r;
  };
  render(30);
  $("sumPercent").addEventListener("input", e => render(Number(e.target.value)));
  $("sumCopy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(current.sentences.join("\n"));
      toast("Скопировано ✓");
    } catch (err) {
      warnOnce("clipboard", "Буфер обмена недоступен:", err);
      toast("Не удалось скопировать — браузер запретил доступ к буферу");
    }
  });
  $("sumReplace").addEventListener("click", () => {
    snapNow("краткий пересказ");
    setEditorText(current.sentences.join("\n"));
    closeModal();
    toast("Пересказ вставлен в редактор");
  });
}


function docsOk() { return !!(window.TetrSite && window.TetrSite.IsShell && window.TetrSite.IsShell() === true); }

let currentDocName = null;
let docsRefresh = null;

// — Сортировка списка в «Ящике»: имя / дата / свой порядок (перетаскивание) —

const SORT_KEY = "drawer-sort";
const ORDER_KEY = "drawer-order";
const SORTS = ["name", "date", "custom"];
let sortMode = SORTS.includes(lsGet(SORT_KEY)) ? lsGet(SORT_KEY) : "date";
let docItems = [];
let docOrder = null;
let dragName = null;

async function loadOrder() {
  try {
    const raw = await kvGetString(ORDER_KEY);
    const arr = raw ? JSON.parse(raw) : null;
    docOrder = Array.isArray(arr) ? arr.filter(x => typeof x === "string") : null;
  } catch {
    docOrder = null;
  }
}

function saveOrder() {
  kvSet(ORDER_KEY, JSON.stringify(docOrder || []), "— порядок в ящике не сохранился").catch(() => {});
}

function sortedItems(items) {
  const list = items.slice();
  if (sortMode === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  else if (sortMode === "date") list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  else {
    const pos = new Map((docOrder || []).map((n, i) => [n.toLowerCase(), i]));
    list.sort((a, b) => {
      const ia = pos.has(a.name.toLowerCase()) ? pos.get(a.name.toLowerCase()) : 1e9;
      const ib = pos.has(b.name.toLowerCase()) ? pos.get(b.name.toLowerCase()) : 1e9;
      return ia !== ib ? ia - ib : (b.mtime || 0) - (a.mtime || 0);
    });
  }
  return list;
}

function setSortMode(mode) {
  if (!SORTS.includes(mode)) return;
  sortMode = mode;
  lsSet(SORT_KEY, mode);
  renderDocList($("docsList"), docItems, $("docsEmpty"));
  renderDocList($("boxDocsList"), docItems, $("boxDocsEmpty"));
  document.querySelectorAll(".sort-btn").forEach(b => b.classList.toggle("active", b.id === "docSort" + mode[0].toUpperCase() + mode.slice(1)));
}

const fmtDate = t => {
  const d = new Date(Number(t) * 1000);
  if (isNaN(d)) return "";
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function renderDocList(listEl, items, emptyEl) {
  if (!listEl) return;
  listEl.innerHTML = "";
  if (emptyEl) emptyEl.hidden = !!items.length;
  const list = sortedItems(items);
  const draggable = sortMode === "custom" && list.length > 1;
  for (const it of list) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "doc-item";
    b.draggable = draggable;
    b.dataset.tip = "Двойной клик — вставить в текст, правый клик — переименовать или удалить";
    const nm = document.createElement("span");
    nm.className = "doc-name";
    nm.textContent = it.name.replace(/\.json$/i, "");
    nm.title = it.name.replace(/\.json$/i, "");
    const dt = document.createElement("span");
    dt.className = "doc-date";
    dt.textContent = fmtDate(it.mtime);
    b.append(nm, dt);
    b.addEventListener("dblclick", () => insertDocFile(it.name));
    b.addEventListener("contextmenu", e => {
      e.preventDefault();
      openDocPop(e.clientX, e.clientY, it.name);
    });
    if (draggable) {
      b.addEventListener("dragstart", e => {
        dragName = it.name;
        b.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", it.name);
      });
      b.addEventListener("dragend", () => {
        dragName = null;
        b.classList.remove("dragging");
      });
      b.addEventListener("dragover", e => {
        if (!dragName || dragName === it.name) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      });
      b.addEventListener("drop", e => {
        e.preventDefault();
        if (!dragName || dragName === it.name) return;
        const names = list.map(x => x.name);
        names.splice(names.indexOf(dragName), 1);
        names.splice(names.indexOf(it.name), 0, dragName);
        docOrder = names;
        saveOrder();
        renderDocList(listEl, items, emptyEl);
      });
    }
    listEl.appendChild(b);
  }
}

// — Размер узла Tiptap в позициях документа (для сдвига пометок при вставке снизу) —

function nodeSize(n) {
  if (n.type === "text") return (n.text || "").length;
  if (n.type === "hardBreak") return 1;
  if (Array.isArray(n.content)) return n.content.reduce((s, c) => s + nodeSize(c), 0) + 2;
  return 1; // атом (горизонтальная линия и т.п.)
}

function jsonDocSize(doc) {
  if (!doc || !Array.isArray(doc.content)) return 0;
  return doc.content.reduce((s, c) => s + nodeSize(c), 0);
}

// Сдвиг пометок/закладок на off позиций; принимает и {v,items}, и массив.
const shiftMarks = (data, off) => {
  const wrap = Array.isArray(data) ? { v: 1, items: data } : data;
  if (!wrap || !Array.isArray(wrap.items)) return wrap;
  return { ...wrap, items: wrap.items.map(it => ({ ...it, from: (it.from || 0) + off, to: (it.to || 0) + off })) };
};

function parseArticle(raw, name) {
  let art = null;
  try { art = JSON.parse(raw); } catch (err) {
    warnOnce("article-parse:" + name, "Файл статьи повреждён:", err);
    return null;
  }
  if (!art || !art.json || art.json.type !== "doc") return null;
  return art;
}

// Вставка статьи из ящика в приложение. Если блоки не пусты — вопрос:
// с заменой или в продолжение (вставка снизу, пометки обеих частей живы).
async function insertDocFile(name) {
  if (!docsOk()) return;
  const r = JSON.parse(window.TetrSite.ReadArticle(name));
  if (!r.ok) return toast("Не удалось открыть: " + r.reason);
  const art = parseArticle(r.json, name);
  if (!art) return toast("Файл не похож на статью приложения");
  const empty = !getEditorText().trim() && !($("planText") && $("planText").value.trim());
  if (empty) {
    applyArticleReplace(art);
    return;
  }
  openModal("Вставить из ящика", `
    <p class="card-note">Блоки не пусты. Вставить «${esc(name.replace(/\.json$/i, ""))}» с заменой или в продолжение?</p>
    <div class="row-between mt-9">
      <button type="button" class="btn btn-ghost" id="insCancel">Отмена</button>
      <button type="button" class="btn btn-ghost" id="insContinue">В продолжение</button>
      <button type="button" class="btn btn-primary" id="insReplace">С заменой</button>
    </div>`);
  $("insCancel").addEventListener("click", closeModal);
  $("insReplace").addEventListener("click", () => {
    closeModal();
    snapNow("вставка из ящика (замена)");
    applyArticleReplace(art);
  });
  $("insContinue").addEventListener("click", () => {
    closeModal();
    snapNow("вставка из ящика (продолжение)");
    applyArticleContinue(art);
  });
}

function applyArticleReplace(art) {
  if (roomName() !== "office") showTab("office");
  setEditorJson(art.json);
  HandMarks.restore(art.marks || null);
  Bookmarks.restore(art.bookmarks || null);
  const plan = $("planText");
  if (plan) {
    plan.value = typeof art.plan === "string" ? art.plan : "";
    plan.dispatchEvent(new Event("input"));
  }
  currentDocName = null;
  toast("Текст вставлен с заменой");
}

function applyArticleContinue(art) {
  if (roomName() !== "office") showTab("office");
  const cur = getEditorJson();
  const off = jsonDocSize(cur);
  setEditorJson({ type: "doc", content: [ ...(cur.content || []), ...(art.json.content || []) ] });
  HandMarks.restore(shiftMarks(art.marks, off));
  Bookmarks.restore(shiftMarks(art.bookmarks, off));
  const plan = $("planText");
  const add = typeof art.plan === "string" ? art.plan : "";
  if (plan && add.trim()) {
    plan.value = (plan.value ? plan.value.replace(/\s+$/, "") + "\n\n" : "") + add;
    plan.dispatchEvent(new Event("input"));
  }
  currentDocName = null;
  toast("Текст добавлен в продолжение");
}

// — Правый клик в ящике: переименовать —

let docPop = null;

function closeDocPop() {
  if (docPop) {
    docPop.remove();
    docPop = null;
  }
  document.removeEventListener("mousedown", docPopOutside, true);
}

function docPopOutside(ev) {
  if (!docPop || !docPop.contains(ev.target)) closeDocPop();
}

function openDocPop(x, y, name) {
  closeDocPop();
  docPop = document.createElement("div");
  docPop.className = "pop doc-pop";
  docPop.innerHTML = `
    <button type="button" class="pop-item" data-rename="1">Переименовать</button>
    <button type="button" class="pop-item" data-delete="1">Удалить</button>`;
  document.body.appendChild(docPop);
  const w = docPop.offsetWidth, hgt = docPop.offsetHeight;
  docPop.style.left = Math.min(Math.max(4, x), innerWidth - w - 4) + "px";
  docPop.style.top = Math.min(Math.max(4, y), innerHeight - hgt - 4) + "px";
  document.addEventListener("mousedown", docPopOutside, true);
  docPop.addEventListener("click", ev => {
    if (ev.target.closest("[data-rename]")) {
      closeDocPop();
      renameDocFile(name);
      return;
    }
    if (ev.target.closest("[data-delete]")) {
      closeDocPop();
      deleteDocFile(name);
    }
  });
}

function deleteDocFile(name) {
  openModal("Удалить из ящика", `
    <p class="card-note">Удалить «${esc(name.replace(/\.json$/i, ""))}»? Восстановить нельзя.</p>
    <div class="row-between mt-9">
      <button type="button" class="btn btn-ghost" id="delCancel">Отмена</button>
      <button type="button" class="btn btn-primary" id="delGo">Удалить</button>
    </div>`);
  $("delCancel").addEventListener("click", closeModal);
  $("delGo").addEventListener("click", () => {
    const r = JSON.parse(window.TetrSite.DeleteArticle(name));
    if (!r.ok) return toast("Не удалось удалить: " + r.reason);
    closeModal();
    if (currentDocName === name) currentDocName = null;
    if (docsRefresh) docsRefresh();
    toast("Удалено: " + name.replace(/\.json$/i, ""));
  });
}

function renameDocFile(name) {
  const base = name.replace(/\.json$/i, "");
  openModal("Переименовать", `
    <input id="rnName" class="modal-input" type="text" value="${esc(base)}" spellcheck="false">
    <div class="row-between mt-9">
      <button type="button" class="btn btn-ghost" id="rnCancel">Отмена</button>
      <button type="button" class="btn btn-primary" id="rnGo">Переименовать</button>
    </div>`);
  const inp = $("rnName");
  inp.focus();
  inp.select();
  const go = () => {
    const nn = inp.value.trim();
    if (!nn) return toast("Имя пустое");
    if (nn === base) return closeModal();
    const r = JSON.parse(window.TetrSite.RenameArticle(name, nn + ".json"));
    if (!r.ok) return toast("Не удалось переименовать: " + r.reason);
    closeModal();
    if (currentDocName === name) currentDocName = r.name;
    if (docsRefresh) docsRefresh();
    toast("Переименовано: " + r.name.replace(/\.json$/i, ""));
  };
  $("rnCancel").addEventListener("click", closeModal);
  $("rnGo").addEventListener("click", go);
  inp.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      go();
    }
  });
}

// Файл статьи: текст в формате редактора + всё приложенное.
function articlePayload() {
  const plan = $("planText");
  return JSON.stringify({
    v: 1,
    saved: new Date().toISOString(),
    json: getEditorJson(),
    marks: HandMarks.serialize(),
    bookmarks: Bookmarks.serialize(),
    plan: plan ? plan.value : ""
  });
}

// Текущая статья как объект (для склейки при «добавить снизу»).
function articleFromEditor() {
  const plan = $("planText");
  return {
    json: getEditorJson(),
    marks: HandMarks.serialize(),
    bookmarks: Bookmarks.serialize(),
    plan: plan ? plan.value : ""
  };
}

// «Записать» — диалог каждой записи: имя, список файлов, заменить целиком
// (новое имя = создать файл) или добавить снизу к существующему.
async function saveDocAsFile() {
  if (!docsOk()) return toast("Хранилище работает только в приложении");
  if (!getEditorText().trim()) return toast("Текст пуст — нечего сохранять");
  const existing = docItems.map(it => it.name).sort((a, b) => a.localeCompare(b, "ru"));
  openModal("Записать в хранилище", `
    <input id="saveName" class="modal-input" type="text" placeholder="Имя текста…" spellcheck="false" value="${esc(currentDocName ? currentDocName.replace(/\.json$/i, "") : "")}">
    <div id="saveList" class="docs-list save-list">${existing.map(n => `<button type="button" class="doc-item" data-fn="${esc(n)}"><span class="doc-name">${esc(n.replace(/\.json$/i, ""))}</span></button>`).join("")}</div>
    <p class="card-note">Новое имя — создастся файл; существующее — заменится целиком.</p>
    <div class="row-between mt-9">
      <button type="button" class="btn btn-ghost" id="saveCancel">Отмена</button>
      <button type="button" class="btn btn-ghost" id="saveAppend">Добавить снизу</button>
      <button type="button" class="btn btn-primary" id="saveGo">Заменить целиком</button>
    </div>`);
  const inp = $("saveName");
  inp.focus();
  inp.select();
  const target = () => inp.value.trim() + ".json";
  $("saveList").querySelectorAll("[data-fn]").forEach(b => b.addEventListener("click", () => {
    inp.value = b.dataset.fn.replace(/\.json$/i, "");
  }));
  $("saveCancel").addEventListener("click", closeModal);
  $("saveGo").addEventListener("click", () => {
    if (!inp.value.trim()) return toast("Укажите имя");
    const r = JSON.parse(window.TetrSite.WriteArticle(target(), articlePayload()));
    if (!r.ok) return toast("Не удалось записать: " + r.reason);
    currentDocName = r.name;
    closeModal();
    toast("Записано: " + r.name.replace(/\.json$/i, ""));
    if (docsRefresh) docsRefresh();
  });
  $("saveAppend").addEventListener("click", () => {
    const name = target();
    if (!inp.value.trim()) return toast("Укажите имя");
    if (!docItems.some(it => it.name.toLowerCase() === name.toLowerCase()))
      return toast("Такого файла нет — дописывать можно только в существующий");
    const r = JSON.parse(window.TetrSite.ReadArticle(name));
    if (!r.ok) return toast("Не удалось открыть: " + r.reason);
    const art = parseArticle(r.json, name);
    if (!art) return toast("Файл не похож на статью приложения");
    const cur = articleFromEditor();
    const off = jsonDocSize(art.json);
    const merged = {
      v: 1,
      saved: new Date().toISOString(),
      json: { type: "doc", content: [ ...(art.json.content || []), ...(cur.json.content || []) ] },
      marks: { v: 1, items: [ ...(art.marks && art.marks.items || []), ...shiftMarks(cur.marks, off).items ] },
      bookmarks: { v: 1, items: [ ...(art.bookmarks && art.bookmarks.items || []), ...shiftMarks(cur.bookmarks, off).items ] },
      plan: [ (typeof art.plan === "string" ? art.plan : "").trim(), cur.plan.trim() ].filter(Boolean).join("\n\n") + "\n"
    };
    const w = JSON.parse(window.TetrSite.WriteArticle(name, JSON.stringify(merged)));
    if (!w.ok) return toast("Не удалось записать: " + w.reason);
    currentDocName = w.name;
    closeModal();
    toast("Добавлено снизу в: " + w.name.replace(/\.json$/i, ""));
    if (docsRefresh) docsRefresh();
  });
}

// При выходе: обновляем файл статьи, если редактор открыт из хранилища.
function saveDocQuiet() {
  if (!docsOk() || !currentDocName) return;
  try {
    const r = JSON.parse(window.TetrSite.WriteArticle(currentDocName, articlePayload()));
    if (!r.ok) warnOnce("doc-save-exit", "Не удалось сохранить статью при выходе:", r.reason);
  } catch (err) {
    warnOnce("doc-save-exit", "Не удалось сохранить статью при выходе:", err);
  }
}

(function initDocs() {
  const boxList = $("boxDocsList"), boxNote = $("boxDocsNote"), boxEmpty = $("boxDocsEmpty");
  if (!boxList) return;
  function tryInit() {
    if (!docsOk()) return;
    const r = JSON.parse(window.TetrSite.ListArticles());
    if (!r.ok) return;
    docItems = r.items;
    renderDocList(boxList, docItems, boxEmpty);
    if (boxNote) boxNote.textContent = r.items.length ? "текстов: " + r.items.length : "\\data\\drawer";
  }
  tryInit();
  loadOrder();
  document.querySelectorAll(".sort-btn").forEach(b => b.addEventListener("click", () => setSortMode(b.id.replace("docSort", "").toLowerCase())));
  setSortMode(sortMode);
  window.chrome?.webview?.addEventListener("message", e => {
    if (e.data && e.data.cmd === "tetr") tryInit();
  });
  docsRefresh = tryInit;
})();

// Ctrl+S — записать текст в хранилище.
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    saveDocAsFile();
  }
});

// — Панель оттенков открывается кликом по свободному месту верхней панели —
(function initCrownShades() {
  const crown = document.querySelector(".crown");
  const menu = document.getElementById("shadeMenu");
  if (!crown || !menu) return;
  crown.addEventListener("click", e => {
    if (e.target.closest("button") || e.target.closest(".menu-wrap") || e.target.closest(".clock")) return;
    e.stopPropagation();
    closePops();
    menu.hidden = !menu.hidden;
  });
})();

const readability = createReadability();

let readInited = false, readTimer = null;

function fmt1(n) {
  return (Math.round(n * 10) / 10).toLocaleString("ru");
}

function gradeWord(v) {
  if (v < 7) return "простой";
  if (v < 10) return "средний";
  if (v < 13) return "для старших классов";
  return "для вуза";
}

function renderReadability(r) {
  const out = $("readOut");
  let metrics;
  if (r.script === "cyrillic") {

    metrics = [ {
      name: "Лёгкость",
      value: fmt1(r.obornevaEase),
      tip: "Индекс Оборневой (Флеш для русского): чем больше, тем проще"
    }, {
      name: "Класс",
      value: `${fmt1(r.automatedReadabilityIndex)} кл.`,
      tip: `ARI: класс по средней длине слов и предложений — ${gradeWord(r.automatedReadabilityIndex)}`
    }, {
      name: "Кольман–Лиау",
      value: `${fmt1(r.colemanLiauIndex)} кл.`,
      tip: `Буквенный индекс: класс по средней длине слов — ${gradeWord(r.colemanLiauIndex)}`
    } ];
  } else {
    metrics = [ {
      name: "Лёгкость",
      value: fmt1(r.fleschReadingEase),
      tip: `Индекс Флеша: лёгкость текста — чем больше, тем проще (${(r.easeLabel || "").toLowerCase()})`
    }, {
      name: "Школа",
      value: `${fmt1(r.fleschKincaidGrade)} кл.`,
      tip: `Флеша–Кинкейда: классов школы нужно для понимания — ${gradeWord(r.fleschKincaidGrade)}`
    }, {
      name: "Туман",
      value: `${fmt1(r.gunningFog)} кл.`,
      tip: `Индекс тумана Ганнинга: лет обучения — ${gradeWord(r.gunningFog)}`
    }, {
      name: "Сложные слова",
      value: `${fmt1(r.smogIndex)} кл.`,
      tip: `SMOG: класс по доле многосложных слов — ${gradeWord(r.smogIndex)}`
    }, {
      name: "Длина",
      value: `${fmt1(r.automatedReadabilityIndex)} кл.`,
      tip: `ARI: класс по средней длине слов и предложений — ${gradeWord(r.automatedReadabilityIndex)}`
    } ];
  }
  out.innerHTML = metrics.map((m, i) => `${i ? `<span class="rl-sep">·</span>` : ""}<span data-tip="${m.tip}">${m.name} <b>${m.value}</b></span>`).join("");
  out.hidden = false;
}

async function runReadability() {
  const text = getEditorText();
  const out = $("readOut");
  if (!text.trim()) {
    out.hidden = true;
    $("readInfo").textContent = "Текст пуст";
    return;
  }
  $("readInfo").textContent = "Считаю…";
  try {
    if (!readInited) {
      await readability.init();
      readInited = true;
    }
    const r = await readability.run(text);
    $("readInfo").textContent = "Готово";
    renderReadability(r);
  } catch (e) {
    $("readInfo").textContent = "Ошибка: " + e.message;
  }
}

$("chkReadAuto").addEventListener("change", () => {
  if ($("chkReadAuto").checked) runReadability();
});

document.getElementById("editor").addEventListener("editorinput", () => {
  if (!$("chkReadAuto").checked) return;
  clearTimeout(readTimer);
  readTimer = setTimeout(runReadability, 800);
});

if ($("chkReadAuto").checked) runReadability();

window.addEventListener("roomchange", e => {
  if (e.detail.room === "office" && $("chkReadAuto").checked) {
    clearTimeout(readTimer);
    readTimer = setTimeout(runReadability, 250);
  }
});

const SNAP_KEY = "cabinet-snapshots";

const SNAP_MAX = 20;

import { IdbKV } from "./idb.js";

async function loadSnaps() {
  try {
    return await IdbKV.get(SNAP_KEY) || [];
  } catch {
    return [];
  }
}

async function saveSnaps(list) {
  try {
    await IdbKV.put(SNAP_KEY, list);
  } catch (err) {

    warnOnce("snaps-put", "Слепки не сохранились:", err);
  }
}

let lastSnapText = null;

async function snapNow(why) {
  const text = getEditorText();
  if (!text.trim()) {

    lastSnapText = null;
    return;
  }
  if (lastSnapText !== null && lastSnapText === text) return;
  lastSnapText = text;
  const list = await loadSnaps();
  list.push({
    t: Date.now(),
    why: why || "авто",
    text: text
  });
  while (list.length > SNAP_MAX) list.shift();
  await saveSnaps(list);
}

function fmtSnapTime(t) {
  const d = new Date(t);
  return d.toLocaleDateString("ru", {
    day: "numeric",
    month: "short"
  }) + " " + d.toLocaleTimeString("ru", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

async function openSnapsModal() {
  const list = (await loadSnaps()).slice().reverse();
  if (!list.length) {
    openModal("Слепки документа", `<p class="card-note">Слепков пока нет. Они появляются автоматически каждые 5 минут и перед каждой операцией над текстом.</p>`);
    return;
  }
  openModal("Слепки документа", `\n    <p class="card-note mb-9">Последние ${SNAP_MAX} снимков (новые сверху). «Восстановить» заменит текст в редакторе — обычная отмена вернёт как было.</p>\n    ${list.map((s, i) => `\n      <div class="snap-row">\n        <div class="snap-meta">\n          <b>${fmtSnapTime(s.t)}</b>\n          <span class="snap-why">${esc(s.why)}</span>\n          <span class="snap-size">${s.text.length.toLocaleString("ru")} зн.</span>\n        </div>\n        <button type="button" class="btn btn-ghost btn-sm" data-snap-restore="${i}">Восстановить</button>\n      </div>`).join("")}`);
  $("modalBody").querySelectorAll("[data-snap-restore]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const s = list[Number(btn.dataset.snapRestore)];
      await snapNow("перед восстановлением слепка");
      setEditorText(s.text);
      closeModal();
      toast(`Восстановлен слепок от ${fmtSnapTime(s.t)}`);
    });
  });
}

setInterval(() => snapNow("каждые 5 минут"), 5 * 60 * 1e3);

const exporter = createExporter();

const exportFormats = $("exportFormats");

new MutationObserver(() => {
  if (opsMenu.hidden && !exportFormats.hidden) exportFormats.hidden = true;
}).observe(opsMenu, {
  attributes: true,
  attributeFilter: [ "hidden" ]
});

(function initPlanCard() {
  const area = document.getElementById("planText");
  if (!area) return;
  kvGetString("cabinet-plan").then(v => {
    area.value = v || "";
  }).catch(() => {});
  let saveT = null;
  area.addEventListener("input", () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      kvSet("cabinet-plan", area.value, "— план не сохранился").catch(() => {});
    }, 400);
  });
})();

$("btnCharity").addEventListener("click", () => {
  openModal("Реквизиты", `<p class="charity-text">Реквизиты</p>`);
});

const STATS_KEY = "cabinet-stats";

const statTiles = [ ...document.querySelectorAll(".stat[data-k]") ];

const statsModeFull = $("statsModeFull");

const statsModeBrief = $("statsModeBrief");

const statsPickBtn = $("statsPick");

const statsPop = $("statsPop");

const statsState = {
  mode: "full",
  pick: [ "stWords", "stChars", "stRead" ]
};

try {
  const savedStats = JSON.parse(lsGet(STATS_KEY) || "null");
  if (savedStats && (savedStats.mode === "full" || savedStats.mode === "brief")) {
    statsState.mode = savedStats.mode;
    if (Array.isArray(savedStats.pick) && savedStats.pick.length) statsState.pick = savedStats.pick.filter(k => statTiles.some(t => t.dataset.k === k));
  }
} catch (err) {
  warnOnce("stats-parse", "Настройки статистики повреждены — используем стандартные:", err);
}

function saveStatsState() {
  lsSet(STATS_KEY, JSON.stringify(statsState));
}

function applyStatsMode() {
  const brief = statsState.mode === "brief";
  statsModeFull.classList.toggle("active", !brief);
  statsModeBrief.classList.toggle("active", brief);
  statsPickBtn.hidden = !brief;
  statTiles.forEach(tile => {
    const show = !brief || statsState.pick.includes(tile.dataset.k);
    tile.hidden = !show;
  });
}

statsModeFull.addEventListener("click", () => {
  statsState.mode = "full";
  saveStatsState();
  applyStatsMode();
});

statsModeBrief.addEventListener("click", () => {
  statsState.mode = "brief";
  saveStatsState();
  applyStatsMode();
});

statsPop.innerHTML = `<p class="pop-label">Три показателя</p>` + statTiles.map(tile => {
  const k = tile.dataset.k;
  const label = tile.querySelector("i").textContent;
  return `<label class="check check-stat"><input type="checkbox" data-k="${k}" ${statsState.pick.includes(k) ? "checked" : ""}><span class="box" aria-hidden="true"></span><span>${label}</span></label>`;
}).join("");

statsPop.querySelectorAll("input[type='checkbox']").forEach(input => {
  input.addEventListener("change", () => {
    const k = input.dataset.k;
    if (input.checked) {
      if (statsState.pick.length >= 3) {
        input.checked = false;
        toast("Три показателя — снимите один из выбранных");
        return;
      }
      statsState.pick.push(k);
    } else {
      statsState.pick = statsState.pick.filter(x => x !== k);
    }
    saveStatsState();
    applyStatsMode();
  });
});

applyStatsMode();


