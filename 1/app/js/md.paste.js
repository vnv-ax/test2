// md.paste.js — вставка с пониманием разметки Markdown.
// Набранный с клавиатуры текст не трогается: только буфер обмена.
import { mdToDoc } from "./export.helpers.js";
import { toast } from "./common.js";
import { coverOn, coverOff, painted } from "./cover.js";

const MD_LINE = /^\s*(#{1,6}\s+\S|[-*+]\s+\S|\d{1,3}[.)]\s+\S|>|```|~~~|---+\s*$|\*\*\*+\s*$)/;
const MD_INLINE = /\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|(?<![*\w])\*(?!\s)[^*\n]+\*(?![*\w])/;
const COVER_LIMIT = 2000;

export const looksMarkdown = text => String(text || "").split(/\r\n?|\n/).some(l => MD_LINE.test(l) || MD_INLINE.test(l));

// Кусок документа из простого текста: каждая непустая строка — абзац, без оформления.
export const plainDoc = text => String(text || "").replace(/\r\n?/g, "\n").split("\n")
  .filter(l => l.trim()).map(l => ({ type: "paragraph", content: [{ type: "text", text: l.trim() }] }));

// Голая вставка: каждая строка — простой абзац без пометок. Транзакция,
// а не insertContent: правила ввода не срабатывают, спискам взяться неоткуда.
function insertPlain(ed, text) {
  ed.chain().focus().command(({ tr, state, dispatch }) => {
    if (!dispatch) return true;
    const Frag = state.doc.content.constructor;       // prosemirror Fragment
    const Slice = state.doc.slice(0, 1).constructor;  // prosemirror Slice
    const schema = state.schema;
    const paras = String(text).replace(/\r\n?/g, "\n").split("\n")
      .map(l => schema.nodes.paragraph.create(null, l ? schema.text(l) : null));
    tr.replaceSelection(new Slice(Frag.fromArray(paras), 1, 1));
    tr.scrollIntoView();
    dispatch(tr);
    return true;
  }).run();
}

export async function pastePlain(ed) {
  let text = "";
  try { text = await navigator.clipboard.readText(); }
  catch {
    // буфер не отдаётся — следующая обычная вставка пройдёт без форматирования
    plainNext = true;
    toast("Нажмите Контроль+В — текст встанет без форматирования", 3600);
    return;
  }
  if (!text) return toast("Буфер обмена пуст");
  insertPlain(ed, text);
}

let plainNext = false;

// Вставка куска документа; большой текст ложится под полосами, как обычная большая вставка.
function insertDoc(ed, text, content, view) {
  const put = () => ed.chain().focus().insertContent(content).run();
  const sheet = view && view.dom.closest(".sheet");
  if (text.length <= COVER_LIMIT || !sheet) return put();
  coverOn(sheet);
  painted().then(() => { put(); coverOff(sheet); });
}

// true — вставка обработана здесь; false — дальше по цепочке (заглушка «цензурные полосы»)
export function mdPaste(ed, view, event, slice, next) {
  const text = event.clipboardData?.getData("text/plain") || "";
  const plainWanted = event.shiftKey || plainNext;
  plainNext = false;
  // Контроль+Шифт+М или вставка с Шифтом: без всякого форматирования
  if (plainWanted) {
    if (!text) return false;
    event.preventDefault();
    insertPlain(ed, text);
    return true;
  }
  // скопированное из редакторов несёт своё оформление — его не переспрашиваем
  if (event.clipboardData?.getData("text/html") || !looksMarkdown(text)) return next(view, event, slice);
  let content;
  try { content = mdToDoc(text).content || plainDoc(text); }
  catch { content = plainDoc(text); }
  event.preventDefault();
  insertDoc(ed, text, content, view);
  return true;
}
