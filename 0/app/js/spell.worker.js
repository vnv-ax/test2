// Словарь орфографии живёт в отдельном потоке: разбор 3,4 МБ словаря —
// самая тяжёлая операция при запуске, и на главном потоке она бы заморозила
// и заставку, и анимации. Здесь она никому не мешает.

import nspell from "../lib/nspell/nspell.esm.js";

let spell = null;
// Кэш проверенных: одна и та же словоформа не спрашивает словарь повторно.
// Живёт между сообщениями, а не внутри обработчика.
const known = new Map();

self.addEventListener("message", event => {
  const msg = event.data || {};

  if (msg.cmd === "load") {
    const t0 = Date.now();
    Promise.all([
      fetch("../dict/ru_RU.aff").then(r => {
        if (!r.ok) throw new Error("Не удалось загрузить правила словаря (HTTP " + r.status + ")");
        return r.text();
      }),
      fetch("../dict/ru_RU.dic").then(r => {
        if (!r.ok) throw new Error("Не удалось загрузить словарь (HTTP " + r.status + ")");
        return r.text();
      })
    ]).then(([aff, dic]) => {
      const t1 = Date.now();
      spell = nspell(aff, dic);
      self.postMessage({ cmd: "ready", ms: { fetch: t1 - t0, parse: Date.now() - t1 } });
    }).catch(err => {
      self.postMessage({ cmd: "fail", error: String(err && err.message || err) });
    });
    return;
  }

  if (!spell) return;

  if (msg.cmd === "check") {
    const words = Array.isArray(msg.words) ? msg.words : [];
    const wrong = [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      let bad = known.get(w);
      if (bad === undefined) {
        try { bad = !spell.spell(w).correct; } catch { bad = false; }
        if (known.size < 50000) known.set(w, bad);
      }
      if (bad) wrong.push(w);
    }
    self.postMessage({ cmd: "checked", id: msg.id, wrong });
    return;
  }

  if (msg.cmd === "suggest") {
    let list = [];
    try { list = spell.suggest(String(msg.word || "")).slice(0, 6); } catch {}
    self.postMessage({ cmd: "suggested", id: msg.id, list });
  }
});
