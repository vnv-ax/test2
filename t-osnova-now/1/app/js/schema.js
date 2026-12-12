// Общая сборка редактора для обоих листов: расширения и «умная» типографика.
import { getSetting } from "./settings.js";

// Цвет маркера — атрибутом: сам оттенок задаёт тема в CSS (полупрозрачный,
// читаемый на любой бумаге), инлайн-стиль её не перебивает.
function makeHighlight() {
  const { Highlight } = window.TipTapLib;
  return Highlight.configure({ multicolor: true }).extend({
    addAttributes() {
      return {
        color: {
          default: null,
          parseHTML: el => el.getAttribute("data-color") || el.style.backgroundColor,
          renderHTML: attrs => attrs.color ? { "data-color": attrs.color } : {}
        }
      };
    }
  });
}

function makeSpellMark() {
  const { Highlight } = window.TipTapLib;
  return Highlight.configure({ multicolor: false }).extend({
    name: "spellErr",
    addAttributes() { return { color: { default: null, parseHTML: () => null, renderHTML: () => {} } }; },
    parseHTML() { return []; },
    // команд нет: не перебиваем команды настоящего маркера
    addCommands() { return {}; },
    renderHTML({ HTMLAttributes }) { return ["span", { class: "spell-err-w", ...HTMLAttributes }, 0]; }
  });
}

// ————— Типографика при наборе: «ёлочки», тире, многоточие, неразрывные пробелы —————
const NBSP = " ";
const GLUE = new Set(["в","к","с","у","о","и","а","я","на","по","за","из","от","до","во","со","об","не","ни","но","да","же","ли","бы"]);
const OPENERS = /[\s(\[{«„—– ]/;

export function typographyProps() {
  return {
    handleTextInput(view, from, to, text) {
      if (!getSetting("typo") || text.length !== 1) return false;
      const { state } = view;
      const $from = state.doc.resolve(from);
      if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return false;
      const before = state.doc.textBetween(Math.max($from.start(), from - 3), from, "\n", "\n");
      const prev = before.slice(-1);

      // " → «» по контексту
      if (text === '"') {
        const open = !prev || OPENERS.test(prev);
        view.dispatch(state.tr.insertText(open ? "«" : "»", from, to));
        return true;
      }
      // -- → —  (перед тире — неразрывный пробел)
      if (text === "-" && prev === "-") {
        let start = from - 1, ins = "—";
        const pp = before.slice(-2, -1);
        const tr = state.tr;
        if (pp === " ") { tr.insertText(NBSP + ins, from - 2, to); }
        else tr.insertText(ins, start, to);
        view.dispatch(tr);
        return true;
      }
      // ... → …
      if (text === "." && before.slice(-2) === "..") {
        view.dispatch(state.tr.insertText("…", from - 2, to));
        return true;
      }
      // одиночный дефис между пробелами — тоже тире: «слово - » → «слово — »
      if (text === " " && prev === "-" && before.slice(-2, -1) === " ") {
        view.dispatch(state.tr.insertText(NBSP + "—" + NBSP, from - 2, to));
        return true;
      }
      // две заглавные подряд в начале слова: третья буква строчная — вторую опускаем
      // («ПРивет» → «Привет»); слово из одних заглавных (СССР, ООН) не трогаем
      if (/\p{Ll}/u.test(text)) {
        const c1 = before.slice(-1), c2 = before.slice(-2, -1), c0 = before.slice(-3, -2);
        if (/\p{Lu}/u.test(c1) && /\p{Lu}/u.test(c2) && !/\p{L}|\p{N}/u.test(c0)) {
          const tr = state.tr;
          tr.insertText(text, from, to);
          tr.insertText(c1.toLowerCase(), from - 1, from);
          view.dispatch(tr);
          return true;
        }
      }
      // после короткого слова-предлога — неразрывный пробел
      if (text === " ") {
        const line = state.doc.textBetween($from.start(), from, "\n", "\n");
        const m = line.match(/(?:^|[\s («„—])([\p{L}]{1,3})$/u);
        if (m && GLUE.has(m[1].toLowerCase())) {
          view.dispatch(state.tr.insertText(NBSP, from, to));
          return true;
        }
        // пробел после тире — тоже неразрывный
        if (prev === "—") { view.dispatch(state.tr.insertText(NBSP, from, to)); return true; }
      }
      return false;
    }
  };
}

// Клавиши, как в старой версии. Работают в любой раскладке: латиницей их
// ловит TipTap, кириллицу добавляем здесь. accent/unaccent — акцент на выделении.
export function hotkeys() {
  const { Extension } = window.TipTapLib;
  return Extension.create({
    name: "hotkeys",
    addKeyboardShortcuts() {
      const ed = this.editor;
      // Контроль+↑ / Контроль+↓ — каретка прыгает на первую строку текущего
      // (или предыдущего) и следующего абзаца, как в LibreOffice
      const paraJump = dir => () => {
        const { state } = ed;
        const blocks = [];
        state.doc.descendants((n, p) => { if (n.isTextblock) blocks.push(p + 1); return true; });
        if (!blocks.length) return false;
        const $from = state.selection.$from;
        let idx = blocks.findIndex(s => s === $from.start());
        if (idx < 0) { idx = 0; for (let i = 0; i < blocks.length; i++) if (blocks[i] <= $from.pos) idx = i; }
        if (dir > 0) {
          if (idx + 1 < blocks.length) return ed.commands.setTextSelection(blocks[idx + 1]);
          return ed.commands.setTextSelection(state.doc.content.size);
        }
        if ($from.parentOffset === 0 && idx > 0) return ed.commands.setTextSelection(blocks[idx - 1]);
        return ed.commands.setTextSelection(blocks[idx]);
      };
      return {
        // Enter в заголовке закрывает его и начинает обычный абзац
        Enter: () => ed.isActive("heading") ? ed.chain().splitBlock().setParagraph().run() : false,
        "Mod-ArrowUp": paraJump(-1),
        "Mod-ArrowDown": paraJump(1),
        "Mod-0": () => ed.commands.setParagraph(),
        "Mod-1": () => ed.commands.setHeading({ level: 2 }),
        "Mod-2": () => ed.commands.setHeading({ level: 3 }),
        "Mod-Alt-0": () => ed.commands.setParagraph(),
        "Mod-Alt-2": () => ed.commands.setHeading({ level: 2 }),
        "Mod-Alt-3": () => ed.commands.setHeading({ level: 3 }),
        "Mod-к": () => ed.commands.toggleItalic(),
        "Mod-л": () => ed.commands.toggleItalic(),
        "Mod-ш": () => ed.commands.toggleItalic(),   // Контроль+I в русской раскладке
        "Mod-и": () => ed.commands.toggleBold(),
        "Mod-г": () => ed.commands.toggleUnderline(),
        "Mod-я": () => ed.commands.undo(),
        "Mod-н": () => ed.commands.redo(),
        "Mod-а": () => ed.commands.selectAll(),      // Контроль+A в русской раскладке
        "Mod-Alt-ш": () => ed.commands.toggleItalic(),
        "Mod-Alt-и": () => ed.commands.toggleBold(),
        "Mod-Alt-г": () => ed.commands.toggleUnderline()
      };
    }
  });
}

export function buildExtensions(extra = []) {
  const { StarterKit, Underline } = window.TipTapLib;
  return [
    StarterKit.configure({ heading: { levels: [2, 3] } }),
    Underline, makeSpellMark(), makeHighlight(),
    ...extra
  ];
}

export const SCROLL_PROPS = {
  scrollThreshold: { top: 110, bottom: 190, left: 0, right: 0 },
  scrollMargin: { top: 110, bottom: 190, left: 0, right: 0 }
};

// Лист конечен: бумага кончается после текста (плюс нижнее поле листа) и
// никогда не короче экрана — за рост высоты отвечает чистый CSS (style.css,
// .sheet { min-height }), без слушателей прокрутки. Скролл не растягивает
// пустую бумагу: докатился до конца текста — и всё.
