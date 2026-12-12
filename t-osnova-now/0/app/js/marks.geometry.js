// ————————————————————————————————————————————————
// marks.geometry.js — геометрия текста для закладок и пометок.
// Оба слоя рисуют по прямоугольникам настоящего текста: одни и те же
// подсчёты строк живут здесь, чтобы не копировать их в двух файлах.
// ————————————————————————————————————————————————

// Прямоугольники текста от позиции from до позиции to, склеенные по строкам.
// Возвращает [{ left, right, top, bottom }] в координатах окна.
export function lineRects(view, from, to) {
  let rawRects;
  try {
    const a = view.domAtPos(from);
    const b = view.domAtPos(to);
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    rawRects = textNodeRects(range);
  } catch { return []; }
  let lineH = 0;
  try {
    const caret = view.coordsAtPos(Math.min(from + 1, to));
    if (caret) lineH = caret.bottom - caret.top;
  } catch {}
  // слишком высокие куски — не строки текста (пустые блоки, атомы)
  const maxH = lineH ? lineH * 2.2 : 0;
  const rows = [];
  for (const r of rawRects) {
    if (r.width < 1 || r.height < 2) continue;
    if (maxH && r.height > maxH) continue;
    rows.push(r);
  }
  rows.sort((x, y) => x.top - y.top || x.left - y.left);
  const lines = [];
  const sameRow = (p, q) => Math.abs(p.top - q.top) < 4 ||
    (Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)) > 0.4 * Math.min(p.bottom - p.top, q.bottom - q.top);
  for (const r of rows) {
    const last = lines[lines.length - 1];
    if (last && sameRow(last, r)) {
      last.left = Math.min(last.left, r.left);
      last.right = Math.max(last.right, r.right);
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else {
      lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
  }
  return lines;
}

function textNodeRects(range) {
  if (range.collapsed) return [];
  const rects = [];
  for (const [node, s, e] of textSubRanges(range)) {
    try {
      const sub = document.createRange();
      sub.setStart(node, s);
      sub.setEnd(node, e);
      for (const r of sub.getClientRects()) rects.push(r);
    } catch {}
  }
  return rects;
}

// Текстовые узлы, попадающие в диапазон, с их частями внутри диапазона.
function textSubRanges(range) {
  const out = [];
  const root = range.commonAncestorContainer;
  const rootEl = root.nodeType === Node.ELEMENT_NODE ? root : root.parentNode;
  if (!rootEl) return out;
  const startN = range.startContainer, endN = range.endContainer;
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (!n.nodeValue || !range.intersectsNode(n)) continue;
    let s = 0, e = n.nodeValue.length;
    if (n === startN) s = range.startOffset;
    if (n === endN) e = range.endOffset;
    if (n !== startN && n !== endN) {
      let p0 = 0, p1 = 0;
      try { p0 = range.comparePoint(n, 0); p1 = range.comparePoint(n, e); } catch { continue; }
      if (p1 === -1 || (p1 === 0 && p0 === -1)) continue;
      if (p0 === 1 || (p0 === 0 && p1 === 1)) continue;
    }
    if (e > s) out.push([n, s, e]);
  }
  return out;
}

// Совпадают ли два набора прямоугольников (с точностью до пикселя).
export const sameBoxes = (a, b) => a.length === b.length && a.every((x, i) =>
  Math.abs(x.left - b[i].left) <= 1 && Math.abs(x.top - b[i].top) <= 1 &&
  Math.abs(x.width - b[i].width) <= 1 && Math.abs(x.height - b[i].height) <= 1);

// Прямоугольники строк в координатах слоя: сдвиг к левому верхнему углу слоя.
export function boxesFor(lines, overlayBox) {
  return lines.map(l => ({
    left: Math.round(l.left - overlayBox.left),
    top: Math.round(l.top - overlayBox.top),
    width: Math.round(l.right - l.left),
    height: Math.round(l.bottom - l.top)
  }));
}
