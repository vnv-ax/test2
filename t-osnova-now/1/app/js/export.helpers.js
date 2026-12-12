

export function deriveFilename(text, ext) {
  const d = new Date;
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const fallback = `document-${d.getFullYear()}-${mm}-${dd}`;
  let name = "";
  const first = (text || "").split("\n").map(l => l.trim()).find(Boolean);
  // длинная первая строка тоже даёт имя — просто обрезанное
  if (first && !/^\d+\s*[-–—]?\s*$/.test(first)) {
    name = first.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60).replace(/[. ]+$/g, "");
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) name = "document-" + name;
  }
  return `${name || fallback}.${ext}`;
}

function classify(lines) {
  return lines.map(raw => {
    const line = raw.trimEnd();
    const t = line.trim();
    if (!t) return {
      kind: "empty",
      text: line
    };
    if (/^#{1,3}\s+/.test(t)) return {
      kind: "heading",
      level: t.match(/^#+/)[0].length,
      text: t.replace(/^#+\s+/, "")
    };
    if (/^[-*•]\s+/.test(t)) return {
      kind: "bullet",
      text: t.replace(/^[-*•]\s+/, "")
    };
    if (/^\d+[.)]\s+/.test(t)) return {
      kind: "numbered",
      text: t
    };
    const isShortStandalone = t.length <= 80 && !/[.,;:!?…]$/.test(t) && !/[.!?…]/.test(t.slice(0, -1));
    return {
      kind: "para",
      text: t,
      maybeTitle: isShortStandalone
    };
  });
}

// Markdown из структуры документа: заголовки, списки, цитаты, линии и
// начертания берутся из настоящего устройства текста, а не угадываются.
const ESCAPE_MD = /([\\*`_\[\]~])/g;
function mdFromRuns(runs) {
  // соседние куски с одинаковыми начертаниями склеиваются
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.bold === r.bold && last.italic === r.italic && last.strike === r.strike) last.text += r.text;
    else merged.push({ ...r });
  }
  return merged.map(r => {
    // крайние пробелы остаются вне значков: «* слово *» не выделяется
    const lead = (r.text.match(/^\s*/) || [""])[0], trail = (r.text.match(/\s*$/) || [""])[0];
    let s = r.text.slice(lead.length, r.text.length - trail.length).replace(ESCAPE_MD, "\\$1").replace(/\n/g, "  \n");
    if (s) {
      if (r.strike) s = `~~${s}~~`;
      if (r.italic) s = `*${s}*`;
      if (r.bold) s = `**${s}**`;
    }
    return lead + s + trail;
  }).join("");
}

export function buildMarkdown(normDoc) {
  // документа со структурой нет — текст разбирается по виду строк
  if (!normDoc || !Array.isArray(normDoc.blocks)) return buildMarkdownFromText(normDoc);
  const out = [];
  let inList = false;
  for (const b of normDoc.blocks) {
    const list = b.kind === "bullet" || b.kind === "numbered";
    if (list && inList) out.pop();                  // строки одного списка — подряд
    inList = list;
    const indent = "  ".repeat(b.level || 0);
    if (b.kind === "rule") out.push("---", "");
    else if (b.kind === "heading") out.push(`${"#".repeat(b.level)} ${mdFromRuns(b.runs)}`, "");
    else if (b.kind === "bullet") out.push(`${indent}- ${mdFromRuns(b.runs)}`, "");
    else if (b.kind === "numbered") out.push(`${indent}${b.no}. ${mdFromRuns(b.runs)}`, "");
    else if (b.kind === "quote") out.push(`> ${mdFromRuns(b.runs)}`, "");
    else out.push(mdFromRuns(b.runs), "");
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.join("\n") + "\n";
}

function buildMarkdownFromText(doc) {
  const text = String((doc && doc.text) || "");
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const items = classify(lines);
  const out = [];
  let firstParaDone = false;
  let prevEmpty = true;
  for (const it of items) {
    switch (it.kind) {
     case "empty":
      if (!prevEmpty) out.push("");
      prevEmpty = true;
      break;

     case "heading":
      if (!prevEmpty) out.push("");
      out.push(`${"#".repeat(Math.min(it.level, 3))} ${it.text}`, "");
      prevEmpty = true;
      firstParaDone = true;
      break;

     case "bullet":
      out.push(`- ${it.text}`);
      prevEmpty = false;
      break;

     case "numbered":
      out.push(it.text);
      prevEmpty = false;
      break;

     default:
      {
        if (!firstParaDone && it.maybeTitle) {
          out.push(`# ${it.text}`, "");
        } else {
          out.push(it.text, "");
        }
        firstParaDone = true;
        prevEmpty = true;
      }
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n\n").trim() + "\n";
}

function textBlocks(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const items = classify(lines);
  const blocks = [];
  let titleUsed = false;
  for (const it of items) {
    if (it.kind === "empty") continue;
    const runs = [ {
      text: it.text,
      bold: false,
      italic: false,
      underline: false,
      highlight: null
    } ];
    if (!titleUsed && it.kind === "para" && it.maybeTitle) {
      blocks.push({
        kind: "heading",
        text: it.text,
        level: 1,
        runs: runs
      });
      titleUsed = true;
    } else if (it.kind === "heading") {
      blocks.push({
        kind: "heading",
        text: it.text,
        level: Math.min(it.level + 1, 3),
        runs: runs
      });
    } else if (it.kind === "bullet") {
      blocks.push({
        kind: "bullet",
        text: it.text,
        runs: runs
      });
    } else if (it.kind === "numbered") {
      const match = it.text.match(/^(\d+)[.)]\s+(.+)$/);
      blocks.push({
        kind: "numbered",
        text: it.text,
        no: match ? Number(match[1]) : 1,
        runs: match ? [{ ...runs[0], text: match[2] }] : runs
      });
    } else {
      blocks.push({
        kind: "para",
        text: it.text,
        runs: runs
      });
    }
  }
  return blocks;
}

function nodeRuns(nodes) {
  const runs = [];
  for (const n of nodes || []) {
    if (n.type === "text") {
      const run = {
        text: n.text || "",
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        highlight: null
      };
      // окраска орфографии (spellErr) — служебная, в файлы не идёт
      for (const m of n.marks || []) {
        if (m.type === "bold") run.bold = true; else if (m.type === "italic") run.italic = true; else if (m.type === "underline") run.underline = true; else if (m.type === "strike") run.strike = true; else if (m.type === "highlight") run.highlight = (m.attrs && m.attrs.color) || "#FFFF00";
      }
      const last = runs[runs.length - 1];
      const sig = `${run.bold}|${run.italic}|${run.underline}|${run.strike}|${run.highlight}`;
      const lastSig = last ? `${last.bold}|${last.italic}|${last.underline}|${last.strike}|${last.highlight}` : "";
      if (last && lastSig === sig) last.text += run.text; else runs.push(run);
    } else if (n.type === "hardBreak") {
      runs.push({
        text: "\n",
        bold: false,
        italic: false,
        underline: false,
        highlight: null
      });
    }

  }
  return runs;
}

function runsToPlain(runs) {
  return runs.map(r => r.text).join("");
}

const INLINE_ONLY = {
  kind: "para",
  runs: []
};

function normalizeBlocks(blocks) {

  const out = [];
  for (const b of blocks) {
    const empty = b.kind === "para" && !b.runs.length;
    if (empty && (out.length === 0 || (out[out.length - 1].kind === "para" && !out[out.length - 1].runs.length))) continue;
    out.push(b);
  }
  while (out.length && out[out.length - 1].kind === "para" && !out[out.length - 1].runs.length) out.pop();
  return out;
}

function collect(node, listDepth, blocks) {
  for (const n of node.content || []) {
    switch (n.type) {
     case "paragraph":
      blocks.push({
        kind: "para",
        runs: nodeRuns(n.content)
      });
      break;

     case "heading":
      blocks.push({
        kind: "heading",
        level: Math.min(Math.max((n.attrs && n.attrs.level) || 2, 1), 3),
        runs: nodeRuns(n.content)
      });
      break;

     case "bulletList":
      collectLists(n, listDepth, "bullet", blocks);
      break;

     case "orderedList":
      collectLists(n, listDepth, "numbered", blocks);
      break;

     case "blockquote":
      for (const q of n.content || []) {
        if (q.type === "paragraph") blocks.push({
          kind: "quote",
          runs: nodeRuns(q.content)
        }); else collect(q, listDepth, blocks);
      }
      break;

     case "horizontalRule":
      blocks.push({
        kind: "rule",
        runs: []
      });
      break;

     case "codeBlock":
      blocks.push({
        kind: "para",
        runs: nodeRuns(n.content).map(r => ({
          ...r,
          text: r.text.replace(/\n/g, "\n")
        }))
      });
      break;

     default:
      if (n.content) collect(n, listDepth, blocks); else blocks.push({
        ...INLINE_ONLY,
        runs: nodeRuns([ n ])
      });
    }
  }
  return blocks;
}

function collectLists(listNode, depth, kind, blocks) {
  let idx = 0;
  for (const item of listNode.content || []) {
    if (item.type !== "listItem") continue;
    idx += 1;
    let firstPara = true;
    for (const p of item.content || []) {
      if (p.type === "paragraph") {
        const runs = nodeRuns(p.content);
        if (firstPara) {
          firstPara = false;
          if (kind === "bullet") blocks.push({
            kind: "bullet",
            level: Math.min(depth, 2),
            runs: runs
          }); else blocks.push({
            kind: "numbered",
            level: Math.min(depth, 2),
            no: idx,
            runs: runs
          });
        } else blocks.push({
          kind: "para",
          runs: runs
        });
      } else if (p.type === "bulletList" || p.type === "orderedList") {
        collectLists(p, depth + 1, p.type === "bulletList" ? "bullet" : "numbered", blocks);
      } else collect(p, depth, blocks);
    }
  }
}

export function docFromJson(json) {
  if (!json || json.type !== "doc") return null;
  const blocks = collect(json, 0, []);
  const norm = normalizeBlocks(blocks);
  if (!norm.length) return null;
  return {
    blocks: norm,
    title: (norm.find(b => b.kind === "heading") || norm.find(b => b.kind === "para") || {
      runs: []
    }).runs.map(r => r.text).join("").trim().slice(0, 120) || "Документ",
    text: norm.map(b => {
      if (b.kind === "bullet") return `${"  ".repeat(b.level || 0)}— ${runsToPlain(b.runs)}`;
      if (b.kind === "numbered") return `${"  ".repeat(b.level || 0)}${b.no}. ${runsToPlain(b.runs)}`;
      if (b.kind === "rule") return "―――";
      return runsToPlain(b.runs);
    }).join("\n")
  };
}

function docFromText(text) {
  return {
    blocks: textBlocks(text),
    title: (text || "").split("\n").map(l => l.trim()).find(Boolean) || "Документ",
    text: text
  };
}

export function normalizeDoc(doc, text) {
  if (doc && Array.isArray(doc.blocks) && doc.blocks.length) return doc;
  return docFromText(text || (doc && doc.text) || "");
}

// Markdown → документ редактора (Tiptap JSON) — для вставки с разметкой.
// Заголовки, вложенные списки, цитаты, линии, блоки кода; в строках — жирный,
// курсив, зачёркивание, код. Нераспознанное остаётся текстом как есть.
export function mdToDoc(text) {
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const content = [];
  let para = [];

  // пары маркеров: **жирный**, __жирный__, *курсив*, _курсив_, ~~зачёркнутый~~, `код`
  const inline = t => {
    const re = /\*\*(?=\S)([^*]+?\S)\*\*|__(?=\S)([^_]+?\S)__|\*(?=\S)([^*]+?\S)\*|(?<![\w_])_(?=\S)([^_]+?\S)_(?![\w_])|~~(?=\S)([^~]+?\S)~~|`([^`\n]+)`/g;
    const out = [];
    let last = 0, m;
    while ((m = re.exec(t))) {
      if (m.index > last) out.push({ type: "text", text: t.slice(last, m.index) });
      const [, b1, b2, i1, i2, st1, c1] = m;
      const mark = (b1 || b2) ? "bold" : (i1 || i2) ? "italic" : st1 ? "strike" : "code";
      out.push({ type: "text", marks: [{ type: mark }], text: b1 || b2 || i1 || i2 || st1 || c1 });
      last = m.index + m[0].length;
    }
    if (last < t.length) out.push({ type: "text", text: t.slice(last) });
    return out.length ? out : [{ type: "text", text: "" }];
  };
  const flush = () => { if (para.length) content.push({ type: "paragraph", content: inline(para.join(" ")) }); para = []; };

  // списки: стек вложенности — каждый уровень помнит свой список
  const stack = [];
  const closeLists = () => { stack.length = 0; };
  let code = null;

  for (const raw of lines) {
    if (code) {
      if (/^\s*(```|~~~)/.test(raw)) { content.push({ type: "codeBlock", content: [{ type: "text", text: code.join("\n") }] }); code = null; }
      else code.push(raw);
      continue;
    }
    if (/^\s*(```|~~~)/.test(raw)) { flush(); closeLists(); code = []; continue; }
    if (!raw.trim()) { flush(); continue; }

    let m;
    if ((m = raw.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/))) {
      flush(); closeLists();
      content.push({ type: "heading", attrs: { level: Math.min(m[1].length + 1, 3) }, content: inline(m[2]) });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(raw)) { flush(); closeLists(); content.push({ type: "horizontalRule" }); continue; }
    if ((m = raw.match(/^(\s*)([-*+]|\d{1,3}[.)])\s+(.+)$/))) {
      flush();
      const ordered = /\d/.test(m[2]);
      const depth = Math.min(Math.floor(m[1].replace(/\t/g, "  ").length / 2), 2);
      const item = { type: "listItem", content: [{ type: "paragraph", content: inline(m[3]) }] };
      const cur = stack[depth];
      if (cur && cur.ordered === ordered) {
        cur.node.content.push(item);
      } else {
        const node = { type: ordered ? "orderedList" : "bulletList", content: [item] };
        const parent = depth > 0 && stack[depth - 1];
        if (parent) parent.node.content[parent.node.content.length - 1].content.push(node);
        else content.push(node);
        stack.length = depth;
        stack[depth] = { ordered, node };
      }
      continue;
    }
    if ((m = raw.match(/^\s{0,3}>\s?(.*)$/))) {
      flush(); closeLists();
      const prev = content[content.length - 1];
      const p = { type: "paragraph", content: inline(m[1]) };
      if (prev && prev.type === "blockquote") prev.content.push(p); else content.push({ type: "blockquote", content: [p] });
      continue;
    }
    // обычная строка: список закончен
    closeLists();
    para.push(raw.trim());
  }
  if (code) content.push({ type: "codeBlock", content: [{ type: "text", text: code.join("\n") }] });
  flush();
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}
