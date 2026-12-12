// ————————————————————————————————————————————————
// snapshots.js — слепки-версии текста, как в старой версии.
// Держится 20 последних слепков: автоматический каждые 5 минут и перед
// каждой операцией, которая меняет весь текст. Слепок хранится в том же
// зашифрованном хранилище, что и черновик. Любой можно восстановить.
// ————————————————————————————————————————————————

import { kvLoad, kvSet } from "./storage.js";
import { getEditorJson, getEditorText, setEditorJson, setEditorText } from "./app.js";
import { openModal } from "./modal.js";

const KEY = "cabinet-snapshots", MAX = 20, EVERY_MS = 5 * 60 * 1000;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmt = t => {
  try {
    return new Date(t).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch { return ""; }
};

let lastText = null;

async function load() {
  try {
    const list = await kvLoad(KEY);
    return Array.isArray(list.value) ? list.value : [];
  } catch { return []; }
}

// Снять слепок: почему — подсказка в списке. Текст не изменился — слепка нет.
export async function snapNow(why) {
  const text = getEditorText();
  if (!text.trim()) { lastText = null; return; }
  if (lastText !== null && lastText === text) return;
  lastText = text;
  const list = await load();
  list.push({ t: Date.now(), why: why || "авто", text, json: getEditorJson() });
  while (list.length > MAX) list.shift();
  await kvSet(KEY, list, "слепки");
}

// Список слепков, новые сверху; «Восстановить» возвращает текст на лист.
export async function openSnapshots() {
  const list = (await load()).slice().reverse();
  const rows = list.length ? list.map((s, i) => `
    <div class="snap-row">
      <span class="snap-when">${esc(fmt(s.t))}</span>
      <span class="snap-why">${esc(s.why || "авто")}</span>
      <span class="snap-prev"></span>
      <button type="button" class="tray-btn" data-restore="${i}">Восстановить</button>
    </div>`).join("") : `<p class="modal-note">Слепков пока нет. Они появляются автоматически каждые 5 минут и перед каждой операцией, которая меняет весь текст.</p>`;
  const m = openModal(`
    <h3 class="modal-title">Слепки текста</h3>
    ${list.length ? `<p class="modal-note">Последние ${MAX} слепков, новые сверху. Перед восстановлением текущий текст тоже снимается — вернуться можно и обратно.</p><div class="snap-list">${rows}</div>` : rows}`);
  m.v.querySelectorAll(".snap-row").forEach((row, i) => {
    row.querySelector(".snap-prev").textContent = String(list[i].text || "").replace(/\s+/g, " ").trim().slice(0, 110);
  });
  m.v.querySelectorAll("[data-restore]").forEach(btn => btn.addEventListener("click", async () => {
    const s = list[Number(btn.dataset.restore)];
    if (!s) return;
    await snapNow("перед восстановлением слепка");
    if (s.json && s.json.content) setEditorJson(s.json); else setEditorText(s.text);
    m.close();
  }));
}

// Автоматический слепок — только когда приложение открыто и разблокировано.
setInterval(() => {
  if (document.getElementById("lock") || document.hidden) return;
  snapNow("каждые 5 минут");
}, EVERY_MS);
