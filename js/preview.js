/* ГОСТРУКТОР · preview.js
   Рисует ленту элементов (layout.js) страницами A4 в миллиметрах.
   — абзацы переносятся между листами по строкам (как в Word), с защитой от одиночных строк;
   — заголовки и реквизиты «держатся» со следующим элементом (keep-with-next);
   — элементы несут data-zone / data-rq: по ним на экране работают нажатия на зоны. */
(function () {
  const G = typeof window !== "undefined" ? (window.GS = window.GS || {}) : null;
  const M = G.model;

  const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
  const mm = v => `${v}mm`;

  function runsInto(node, runs, bold) {
    runs.forEach(r => {
      const need = r.bold || r.italic || r.underline || bold || r.ph;
      if (!need) { node.appendChild(document.createTextNode(r.text)); return; }
      const s = document.createElement(r.bold || bold ? "strong" : "span");
      if (r.ph) s.className = "ph";
      if (r.italic) s.style.fontStyle = "italic";
      if (r.underline) s.style.textDecoration = "underline";
      s.textContent = r.text;
      node.appendChild(s);
    });
  }

  function tag(n, it) {
    if (it.zone) n.dataset.zone = it.zone;
    if (it.rq) n.dataset.rq = it.rq;
    if (it.req) n.dataset.req = it.req;
    if (it.block) n.dataset.block = it.block;
  }

  function paraNode(it, L, colW) {
    const n = el("div", `gp al-${it.align}`);
    tag(n, it);
    n.style.marginLeft = mm(it.indL); n.style.marginRight = mm(it.indR);
    n.style.textIndent = mm((it.first || 0) - (it.hang || 0));
    n.style.marginTop = mm(it.before || 0); n.style.marginBottom = mm(it.after || 0);
    n.style.lineHeight = String(it.line || 1);
    if (it.pt) n.style.fontSize = `${it.pt}pt`;
    if (it.split) n.dataset.split = "1";
    runsInto(n, it.runs || [], it.bold);
    const boxW = (colW ?? L.page.tw) - (it.indL || 0) - (it.indR || 0);
    (it.tab || []).forEach(t => {
      if (!t.text) return;
      const s = el("span", "gp-tab" + (t.ph ? " ph" : ""));
      s.style.position = "absolute"; s.style.top = "0"; s.style.whiteSpace = "pre"; s.style.textIndent = "0";
      if (t.align === "right") s.style.right = mm(Math.max(0, boxW - t.pos));
      else if (t.align === "center") { s.style.left = mm(t.pos); s.style.transform = "translateX(-50%)"; }
      else s.style.left = mm(t.pos);
      s.textContent = t.text;
      n.appendChild(s);
    });
    return n;
  }

  function ghostNode(it, L, colW) {
    const g = el("div", "gp-ghost" + (it.big ? " big" : "") + (it.compact ? " compact" : ""));
    tag(g, it);
    g.setAttribute("role", "button"); g.tabIndex = 0;
    g.style.marginTop = mm(it.before || 0);
    const w = it.w, tw = colW ?? L.page.tw;
    if (!colW && w && w < tw) {
      if (it.align === "right") g.style.marginLeft = mm(tw - w);
      else if (it.align === "center") { g.style.marginLeft = mm((tw - w) / 2); }
      g.style.width = mm(w);
    }
    const t = el("span", "gh-l"); t.textContent = it.label; g.appendChild(t);
    if (it.hint) { const h = el("span", "gh-h"); h.textContent = it.hint; g.appendChild(h); }
    if (it.big) {
      const row = el("span", "gh-row");
      const b1 = el("button", "gh-btn primary"); b1.type = "button"; b1.dataset.act = "paste"; b1.textContent = "Вставить из буфера";
      const b2 = el("button", "gh-btn"); b2.type = "button"; b2.dataset.act = "example"; b2.textContent = "Показать пример";
      const b3 = el("button", "gh-btn"); b3.type = "button"; b3.dataset.act = "write"; b3.textContent = "Написать";
      row.append(b1, b3, b2); g.appendChild(row);
    }
    return g;
  }

  function itemNode(it, L, colW) {
    if (it.type === "para") return paraNode(it, L, colW);
    if (it.type === "ghost") return ghostNode(it, L, colW);
    if (it.type === "cols") {
      const colsArr = it.cols || [{ w: it.leftW, items: it.left }, { w: it.rightW, items: it.right }];
      const wrap = el("div", "gs-cols");
      wrap.style.marginTop = mm(Math.max(0, ...colsArr.map(c => c.items[0]?.before || 0)));
      colsArr.forEach((c, i) => {
        if (i && it.gap > 0) { const g = el("div"); g.style.width = mm(it.gap); g.style.flex = "0 0 auto"; wrap.appendChild(g); }
        const col = el("div", "gs-col"); col.style.width = mm(c.w);
        c.items.forEach((x, j) => { const p = itemNode(x, L, c.w); if (j === 0) p.style.marginTop = "0"; col.appendChild(p); });
        wrap.appendChild(col);
      });
      return wrap;
    }
    if (it.type === "image") {
      const w = el("div", "gs-img"); tag(w, it); w.style.marginTop = mm(it.before || 0);
      w.style.justifyContent = it.align === "center" ? "center" : it.align === "right" ? "flex-end" : "flex-start";
      const img = document.createElement("img"); img.src = it.src; img.alt = "";
      img.style.width = mm(it.wMm); img.style.height = mm(it.hMm);
      w.appendChild(img); return w;
    }
    if (it.type === "stamp") {
      const b = el("div", "gs-stamp"); tag(b, it); b.style.marginTop = mm(it.before || 0); b.style.width = mm(it.wMm);
      b.style.fontSize = `${it.pt}pt`; b.style.lineHeight = "1";
      it.lines.forEach((t, i) => { const p = el("div", "gp al-left"); p.textContent = t; if (i) p.style.marginTop = "1mm"; b.appendChild(p); });
      return b;
    }
    return el("div");
  }

  /* — разбиение абзаца по строкам — */
  function textNodesOf(p) {
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest(".gp-tab") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    const out = []; let acc = 0, n;
    while ((n = w.nextNode())) { out.push({ node: n, start: acc, end: acc + n.nodeValue.length }); acc += n.nodeValue.length; }
    return { list: out, total: acc };
  }
  function topAt(list, off) {
    const seg = list.find(s => off >= s.start && off < s.end); if (!seg) return null;
    const r = document.createRange(); r.setStart(seg.node, off - seg.start); r.setEnd(seg.node, off - seg.start + 1);
    const rc = r.getClientRects(); return rc.length ? rc[0].top : null;
  }
  /* смещение первого символа строки, начинающейся не выше limitTop */
  function offsetAtLine(list, total, limitTop) {
    let lo = 0, hi = total;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      let t = null, k = mid;
      while (k < total && (t = topAt(list, k)) === null && k - mid < 6) k++;
      if (t === null) { hi = mid; continue; }
      if (t >= limitTop) hi = mid; else lo = mid + 1;
    }
    return lo;
  }

  function splitPara(body, p, overflow) {
    if (!p.dataset.split) return null;
    const cs = getComputedStyle(p);
    let lineH = parseFloat(cs.lineHeight); if (!(lineH > 0)) lineH = parseFloat(cs.fontSize) * 1.15;
    const total = Math.round(p.offsetHeight / lineH);
    if (total < 4) return null;
    const bRect = body.getBoundingClientRect(), pRect = p.getBoundingClientRect();
    const scale = bRect.height / (body.clientHeight || bRect.height) || 1;
    const avail = (bRect.bottom - pRect.top) / scale;
    let fit = Math.floor((avail + 0.5) / lineH);
    if (fit >= total) return null;
    if (total - fit < 2) fit = total - 2;           // не оставляем одну строку на следующем листе
    for (let attempt = 0; attempt < 4 && fit >= 2; attempt++, fit--) {
      const backup = p.cloneNode(true);
      const { list, total: N } = textNodesOf(p);
      const limit = pRect.top + fit * lineH * scale - lineH * scale * 0.3;
      const k = offsetAtLine(list, N, limit);
      if (k <= 0 || k >= N) return null;
      const seg = list.find(s => k >= s.start && k < s.end) || list[list.length - 1];
      const range = document.createRange();
      range.setStart(seg.node, Math.min(k - seg.start, seg.node.nodeValue.length));
      range.setEnd(p, p.childNodes.length);
      const frag = range.extractContents();
      const tail = p.cloneNode(false);
      tail.appendChild(frag);
      tail.style.textIndent = "0mm"; tail.style.marginTop = "0"; tail.dataset.cont = "1"; delete tail.dataset.req;
      const trimEnd = n => { if (n && n.nodeType === 3) n.nodeValue = n.nodeValue.replace(/\s+$/, ""); else if (n && n.lastChild) trimEnd(n.lastChild); };
      const trimStart = n => { if (n && n.nodeType === 3) n.nodeValue = n.nodeValue.replace(/^\s+/, ""); else if (n && n.firstChild) trimStart(n.firstChild); };
      trimEnd(p.lastChild); trimStart(tail.firstChild);
      if (p.classList.contains("al-justify")) p.style.textAlignLast = "justify";
      p.style.marginBottom = "0";
      if (!overflow(body)) return tail;
      p.replaceWith(backup); p = backup;               // не сошлось — откат и на строку меньше
    }
    return null;
  }

  function chainsOf(items) {
    const out = []; let i = 0;
    while (i < items.length) {
      if (items[i].type === "pagebreak") { out.push({ brk: true }); i++; continue; }
      const chain = [items[i]];
      while (items[i].keep && i + 1 < items.length && items[i + 1].type !== "pagebreak") { i++; chain.push(items[i]); }
      out.push({ items: chain }); i++;
    }
    return out;
  }

  function renderPages(host, L, st, o = {}) {
    host.textContent = "";
    const inner = el("div", "pg-inner");
    const stack = el("div", "pg-stack");
    inner.appendChild(stack); host.appendChild(inner);
    const { page } = L;
    const zoneMm = st.layout === "corner" ? 80 : 120;
    let pageEl = null, bodyEl = null, count = 0;

    const newPage = () => {
      pageEl = el("div", "pg");
      pageEl.dataset.guides = o.guides ? "1" : "0";
      pageEl.style.setProperty("--ml", mm(page.mL)); pageEl.style.setProperty("--mr", mm(page.mR));
      pageEl.style.setProperty("--mt", mm(page.mT)); pageEl.style.setProperty("--mb", mm(page.mB));
      pageEl.style.setProperty("--docfont", o.family || M.FONT_STACK[st.font]);
      pageEl.style.setProperty("--docpt", `${L.font.pt}pt`);
      pageEl.style.setProperty("--docline", String(L.font.line));
      bodyEl = el("div", "pg-body");
      pageEl.appendChild(bodyEl);
      if (o.guides) {
        pageEl.appendChild(el("div", "pg-guide pg-gm"));
        [[page.mL, "зона реквизитов"], [page.W - page.mR - zoneMm, "адресат / грифы"]].forEach(([x, label]) => {
          const z = el("div", "pg-guide pg-gz");
          z.style.left = mm(x); z.style.width = mm(zoneMm); z.style.top = mm(page.mT); z.style.height = "60mm";
          const t = el("span", "pg-gl"); t.textContent = `${label} · ${zoneMm} мм`; z.appendChild(t); pageEl.appendChild(z);
        });
      }
      const pn = el("div", "pg-label"); pn.textContent = `лист ${count + 1}`; pageEl.appendChild(pn);
      if (count === 0) {
        if (L.header.emblem) {
          const e = el("div", "pg-emblem"); e.dataset.zone = "blank"; e.dataset.rq = "emblem";
          const i = document.createElement("img"); i.src = L.header.emblem.dataUrl; i.alt = "";
          i.style.width = mm(L.header.emblem.wMm); i.style.height = mm(L.header.emblem.hMm);
          e.appendChild(i); pageEl.appendChild(e);
        }
        if (L.header.control) { const c = el("div", "pg-ctrl"); c.textContent = "Контроль"; c.dataset.zone = "blank"; c.dataset.rq = "control"; pageEl.appendChild(c); }
        if (L.footer.qr) {
          const f = el("div", "pg-foot");
          { const i = document.createElement("img"); i.src = L.footer.qr.dataUrl; i.alt = "";
            i.style.width = mm(L.footer.qr.wMm); i.style.height = mm(L.footer.qr.hMm); i.style.marginLeft = "auto"; i.dataset.zone = "marks"; i.dataset.rq = "qr"; f.appendChild(i); }
          pageEl.appendChild(f);
        }
      } else if (L.header.number) {
        const n = el("div", "pg-no"); n.textContent = String(count + 1); pageEl.appendChild(n);
      }
      stack.appendChild(pageEl); count++;
      return bodyEl;
    };

    const overflow = b => b.scrollHeight > b.clientHeight + 1;
    newPage();

    const place = nodes => {
      const had = bodyEl.children.length;
      nodes.forEach(n => bodyEl.appendChild(n));
      if (!overflow(bodyEl)) return;
      let last = nodes[nodes.length - 1];
      let tail = splitPara(bodyEl, last, overflow);
      if (!tail && had > 0) {
        nodes.forEach(n => n.remove());
        newPage(); nodes.forEach(n => bodyEl.appendChild(n));
        if (!overflow(bodyEl)) return;
        tail = splitPara(bodyEl, last, overflow);
      }
      let guard = 0;
      while (tail && guard++ < 40) {
        newPage(); bodyEl.appendChild(tail); last = tail;
        if (!overflow(bodyEl)) return;
        tail = splitPara(bodyEl, last, overflow);
      }
    };

    chainsOf(L.items).forEach(c => {
      if (c.brk) { newPage(); return; }
      place(c.items.map(it => itemNode(it, L)));
    });

    /* 5.25: отметка об исполнителе — на последнем листе, от левого поля */
    if (L.footer.executor.length && stack.lastChild) {
      const t = el("div", "pg-foot-e"); t.style.fontSize = `${L.footer.executorPt}pt`;
      t.textContent = L.footer.executor.join(", "); t.dataset.zone = "marks"; t.dataset.rq = "executor";
      stack.lastChild.appendChild(t);
    }

    /* Якоря: первая нода каждой зоны получает tabindex для клавиатуры */
    const seen = new Set();
    inner.querySelectorAll("[data-zone]").forEach(n => {
      if (n.hasAttribute("tabindex")) return;
      if (!seen.has(n.dataset.zone + n.dataset.rq)) { seen.add(n.dataset.zone + n.dataset.rq); n.tabIndex = 0; n.setAttribute("role", "button"); }
    });
    return { pages: count, inner };
  }

  const api = { renderPages };
  if (G) G.preview = api; else module.exports = api;
})();
