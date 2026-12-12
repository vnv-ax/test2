// Счёт статистики в отдельном потоке: на пятимегабайтном тексте он идёт
// секунды, и на главном потоке заморозил бы лист. Обычный (не module)
// воркер: импорты в нём не нужны, код счёта лежит здесь же.

const ABBR_BEFORE = [
  "т.е.", "т.к.", "т.н.", "т.о.", "т.с.", "см.",
  "ул.", "кв.", "стр.", "акад.", "проф.", "доц.", "мл.", "ст.", "г."
];
const ABBR_END = ["т.д.", "т.п.", "др.", "пр.", "руб.", "коп.", "гг.", "вв."];
const SENTINEL_OPEN = "\u0001", SENTINEL_CLOSE = "\u0002", SENTINEL_SPACE = "\u0003";
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RE_ABBR_ALL = new RegExp(
  [...ABBR_BEFORE, ...ABBR_END].slice().sort((a, b) => b.length - a.length).map(escapeRe).join("|"), "giu");
const END_SET = new Set(ABBR_END);
const RE_NEW_SENTENCE = /^[\s]*[\p{Lu}]/u;
const RE_INITIALS = /(?<![\p{L}\p{N}])(\p{Lu})\.\s?(\p{Lu})\.|(?<![\p{L}\p{N}])(\p{Lu})\.(?=\s\p{Lu})/gu;
const RE_DECIMAL = /(\d)\.(?=\d)/g;

function maskAbbreviations(text) {
  const mask = m => SENTINEL_OPEN + m.replace(/\s/g, SENTINEL_SPACE) + SENTINEL_CLOSE;
  return text.replace(RE_INITIALS, mask)
    .replace(RE_DECIMAL, "$1" + SENTINEL_OPEN + "." + SENTINEL_CLOSE)
    .replace(RE_ABBR_ALL, (m, offset, s) => {
      if (END_SET.has(m.toLowerCase()) && RE_NEW_SENTENCE.test(s.slice(offset + m.length))) return m;
      return mask(m);
    });
}
function unmaskAbbreviations(text) {
  return text.split(SENTINEL_OPEN).join("").split(SENTINEL_CLOSE).join("").split(SENTINEL_SPACE).join(" ");
}
function countSentences(text) {
  const masked = maskAbbreviations(text.replace(/\r\n?/g, "\n"));
  const raw = masked.split(/(?<=[.!?…]["»)]?)\s+/);
  let n = 0;
  for (const part of raw) {
    let s = part;
    if (s.indexOf(SENTINEL_OPEN) !== -1) s = unmaskAbbreviations(s);
    s = s.trim();
    if (s && /[\p{L}\p{N}]/u.test(s)) n++;
  }
  return n;
}
function estimateTokens(text, chars) {
  let cyr = 0, letters = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0x400 && c <= 0x4FF) { cyr++; letters++; continue; }
    if (c < 0x80) { if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) letters++; continue; }
    if (/\p{L}/u.test(text[i])) letters++;
  }
  return Math.round(cyr * 2 >= letters && letters > 0 ? chars / 2.7 : chars / 4);
}
function countStats(text) {
  const chars = text.length;
  const lines = text ? text.replace(/\r\n?/g, "\n").split("\n").length : 0;
  const words = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
  let charsNS = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const isSpace = c === 9 || c === 10 || c === 11 || c === 12 || c === 13 || c === 32 || c === 0xA0 || c === 0x1680 ||
      (c >= 0x2000 && c <= 0x200A) || c === 0x2028 || c === 0x2029 || c === 0x202F || c === 0x205F || c === 0x3000 || c === 0xFEFF;
    if (!isSpace) charsNS++;
  }
  const low = new Map(), seen = new Set();
  for (const w of words) {
    let l = low.get(w);
    if (l === undefined) { l = w.toLowerCase(); low.set(w, l); }
    seen.add(l);
  }
  return {
    chars, charsNS, lines,
    words: words.length, unique: seen.size, sentences: countSentences(text),
    read: words.length / 200, speak: words.length / 130, tokens: estimateTokens(text, chars)
  };
}

self.addEventListener("message", e => {
  const m = e.data || {};
  if (m.cmd !== "count") return;
  let result = null;
  try { result = countStats(m.text || ""); } catch (err) { result = { error: String(err && err.message || err) }; }
  self.postMessage({ id: m.id, result });
});
