/* ГОСТРУКТОР · layout.js
   Из состояния документа строит «ленту» элементов листа по ГОСТ Р 7.0.97-2025.
   Одна и та же лента идёт и на экран, и в DOCX, и в печать.
   Для экрана (opts.ghosts) добавляются «призраки» — пустые поля, на которые можно нажать,
   и подсказки-заполнители. Каждый элемент помечен зоной (zone) и реквизитом (rq). */
(function () {
  const G = typeof window !== "undefined" ? (window.GS = window.GS || {}) : null;
  const M = G ? G.model : require("./model.js");
  const { ATT_REF_BY_TYPE, docTypeText, formatDate, isLetter, isPersonalDoc, measureMm, noAttMark, noPlace, normalizeEtiquette, normalizeName } = M;

  const P = o => ({ type: "para", runs: [], align: "left", pt: null, line: 1, before: 0, after: 0,
    indL: 0, indR: 0, first: 0, hang: 0, keep: false, req: "", bold: false, tab: null, zone: "", rq: "", ...o });
  const R = (text, o = {}) => ({ text: String(text ?? ""), ...o });
  const lines = s => String(s || "").split("\n").map(x => x.trim()).filter(Boolean);

  /* 5.16/5.20: «УТВЕРЖДАЮ»/«СОГЛАСОВАНО» ставит должностное лицо; для документа или органа — «УТВЕРЖДЕНО» (-Н, -А, -Ы по виду документа) */
  const stampWord = (cfg, word) => {
    const w = (cfg.word || word).toUpperCase();
    if (cfg.kind !== "person" && (w === "УТВЕРЖДАЮ")) return "УТВЕРЖДЕНО";
    return w;
  };
  function stampLines(cfg, word) {
    const out = [];
    if (cfg.kind === "person") {
      out.push(stampWord(cfg, word));
      lines(cfg.position).forEach(l => out.push(l));
      out.push(`__________ ${normalizeName(cfg.name)}`);
      if (cfg.date) out.push(formatDate(cfg.date, "digits"));
    } else if (cfg.kind === "document") {
      out.push(stampWord(cfg, word));
      out.push([cfg.docKind, cfg.org].filter(Boolean).join(" "));
      out.push([cfg.docDate ? `от ${formatDate(cfg.docDate, "words")}` : "", cfg.docNumber ? `№ ${cfg.docNumber}` : ""].filter(Boolean).join(" "));
    } else {
      out.push(stampWord(cfg, word));
      if (cfg.board) out.push(cfg.board);
      out.push(`(протокол ${cfg.protDate ? `от ${formatDate(cfg.protDate, "digits")}` : "от ________"}${cfg.protNumber ? ` № ${cfg.protNumber}` : " № ____"})`);
    }
    return out.filter(Boolean);
  }

  function buildLayout(st, opts = {}) {
    const gh = !!opts.ghosts;
    const U = st.use || {};
    const personal = isPersonalDoc(st);
    const pt = +st.pt || 14;
    const textLine = +st.spacing === 1 ? 1 : 1.5;
    const mL = st.longStorage ? 30 : 20, mR = 10;
    const emblemTop = st.emblem && st.emblem.place === "center";
    const mT = 20 + (emblemTop ? st.emblem.hMm + 5 : 0);
    const mB = 20 + (st.qr ? st.qr.hMm + 4 : 0) + 0;
    const W = 210, H = 297, tw = W - mL - mR;
    const zone = st.layout === "corner" ? 80 : 120;
    const zL = { indR: Math.max(0, tw - zone) };
    const zR = { indL: Math.max(0, tw - zone) };
    const zC = { indL: Math.max(0, (tw - zone) / 2), indR: Math.max(0, (tw - zone) / 2) };
    const reqAlign = st.reqAlign === "center" ? "center" : "left";
    const extra = pt * 0.3527778 * 1.15 * textLine;
    const items = [];
    const push = (...xs) => items.push(...xs);

    /* строки поля; если пусто, но реквизит добавлен — заполнитель (только на экране) */
    const lns = (text, used, ph) => {
      const a = lines(text).map(t => ({ t, ph: false }));
      return a.length ? a : (gh && used ? [{ t: ph, ph: true }] : []);
    };
    const req = (text, o = {}) => {
      const { ph, ...rest } = o;
      return P({ runs: [R(text, { bold: o.bold, ph: !!ph })], line: 1, keep: true, align: reqAlign, ...rest });
    };
    const reqBlock = (arr, o = {}) => arr.map((t, i) => req(t.t ?? t, { ...o, ph: t.ph, before: i === 0 ? (o.before ?? extra) : 0 }));
    const body = (runs, o = {}) => P({ runs, align: "justify", first: 12.5, line: textLine, ...o });
    const ghost = (zoneId, rq, label, o = {}) => ({ type: "ghost", zone: zoneId, rq, label, ...o });
    const strip = x => ({ ...x, indL: 0, indR: 0 });
    const tag = (arr, zoneId, rq) => arr.map(x => ({ ...x, zone: x.zone || zoneId, rq: x.rq || rq }));

    /* ——— Титульный лист (приложение А) ——— */
    if (st.titlePage) {
      const tpAgr = st.agreement.on ? stampLines(st.agreement, "СОГЛАСОВАНО").map(t => req(t, { align: "left", req: "20", zone: "blank", rq: "agreement" })) : [];
      const tpApr = st.approval.on ? stampLines(st.approval, "УТВЕРЖДАЮ").map(t => req(t, { align: "right", req: "16", zone: "addr", rq: "approval" })) : [];
      if (U.orgName) lns(st.org.name, true, "Наименование организации").forEach(l => push(req(l.t, { align: "center", ...zC, bold: st.boldOrg && !l.ph, ph: l.ph, req: "05", zone: "blank", rq: "orgName" })));
      if (U.orgName && st.org.short) push(req(`(${st.org.short})`, { align: "center", ...zC, req: "05", zone: "blank", rq: "orgName" }));
      push(P({ runs: [], before: extra * 2, keep: false }));
      if (tpAgr.length || tpApr.length)
        push({ type: "cols", gap: 0, cols: [{ w: Math.floor(tw / 2), items: tpAgr }, { w: Math.ceil(tw / 2), items: tpApr }] });
      push(P({ runs: [], before: extra * 6, keep: false }));
      if (docTypeText(st)) push(req(docTypeText(st), { align: "center", bold: st.boldDocType, req: "09", zone: "title", rq: "docType" }));
      if (st.title) push(...lines(st.title).map(t => req(t, { align: "center", ...zC, bold: st.boldTitle, before: extra, req: "17", zone: "title", rq: "title" })));
      push(P({ runs: [], before: extra * 10 }));
      const py = [st.place, st.date ? String(+st.date.slice(0, 4)) : ""].filter(Boolean).join(" — ");
      if (py) push(req(py, { align: "center", req: "13", zone: "meta", rq: "place" }));
      push({ type: "pagebreak" });
    }

    /* ——— Верх первого листа ——— */
    if (U.formCode) {
      const l = lns(st.formCode, true, "Код формы");
      push(req(l[0].t, { align: "right", before: 0, req: "04", ph: l[0].ph, zone: "addr", rq: "formCode" }));
    }
    if (U.access) {
      const al = lns(st.access.text, true, "Гриф ограничения доступа");
      push(...reqBlock(al, { align: "right", before: 0, req: "14", zone: "addr", rq: "access" }));
      if (st.access.copy) push(req(`Экз. № ${st.access.copy}`, { align: "right", req: "14", zone: "addr", rq: "access" }));
    }

    /* Бланк: левая/центральная часть (05–08) */
    const orgItems = [];
    if (U.orgName) {
      if (st.org.parent) lines(st.org.parent).forEach(t => orgItems.push(req(t, { bold: st.boldOrg, before: 0, req: "05", zone: "blank", rq: "orgName" })));
      lns(st.org.name, true, "Наименование организации").forEach((l, i) => orgItems.push(req(l.t, { bold: st.boldOrg && !l.ph, ph: l.ph, before: 0, req: i === 0 && !st.org.parent ? "05" : "", zone: "blank", rq: "orgName" })));
      if (st.org.short) orgItems.push(req(`(${st.org.short})`, { before: 0, zone: "blank", rq: "orgName" }));
    }
    if (U.orgUnit) lns(st.org.unit, true, "Структурное подразделение").forEach(l => orgItems.push(req(l.t, { ph: l.ph, before: 0, req: "06", zone: "blank", rq: "orgUnit" })));
    if (U.orgPosition) {
      const t = (st.org.position || "").trim();
      if (t || gh) orgItems.push(req(t || "Должность руководителя", { ph: !t, before: 0, req: "07", zone: "blank", rq: "orgPosition" }));
    }
    if (U.orgInfo) lns(st.org.info, true, "Адрес · телефон · e-mail · ОГРН · ИНН/КПП").forEach((l, i) =>
      orgItems.push(req(l.t, { pt: pt - 1, ph: l.ph, before: i ? 0 : extra / 2, req: "08", zone: "blank", rq: "orgInfo" })));

    /* Адресат (15), гриф утверждения (16) */
    const addrItems = [];
    st.addressees.forEach(a => {
      lns(a.lines, true, "Должность организации\nИ.О. Фамилия").forEach((l, j) => addrItems.push(req(l.t, { ...zR, ph: l.ph, before: j === 0 ? extra : 0, req: "15", zone: "addr", rq: "addressee" })));
      lines(a.address).forEach(t => addrItems.push(req(t, { ...zR, req: "15", zone: "addr", rq: "addressee" })));
    });
    const apprItems = st.approval.on && !st.titlePage ? stampLines(st.approval, "УТВЕРЖДАЮ").map((t, i) => req(t, { ...zR, before: i ? 0 : extra, req: "16", zone: "addr", rq: "approval" })) : [];
    const agrTop = st.agreement.on && st.agreement.place === "top" && !st.titlePage
      ? stampLines(st.agreement, "СОГЛАСОВАНО").map(t => req(t, { req: "20", zone: "blank", rq: "agreement" })) : [];

    const logoType = st.emblem?.type || "emblem";
    const logoReqNo = logoType === "herb" ? "01" : logoType === "tm" ? "03" : "02";
    const logoLeft = !!(st.emblem && st.emblem.place === "left");
    const logoItem = logoLeft ? { type: "image", src: st.emblem.dataUrl, wMm: st.emblem.wMm, hMm: st.emblem.hMm, align: "left", before: 0, req: logoReqNo, zone: "blank", rq: "emblem" } : null;
    const blankHas = !!(orgItems.length || agrTop.length || st.emblem);
    const addrHas = !!(addrItems.length || apprItems.length || (U.formCode || U.access));
    const blankGhost = () => ghost("blank", "orgName", "Бланк организации", { hint: "эмблема · наименование · адрес", align: st.layout === "long" ? "center" : "left", w: zone });
    const addrGhost = () => ghost("addr", "addressee", "Адресат", { hint: "кому адресован документ", align: "right", w: zone });

    if (personal) {
      if (logoItem) push(logoItem);
      if (addrItems.length || apprItems.length) push(...[...apprItems, ...addrItems].map((x, i) => ({ ...x, before: i === 0 ? 0 : x.before })));
      else if (gh) push(addrGhost());
      if (U.sender) lns(st.sender, true, "от Иванова Ивана Ивановича,\nпроживающего по адресу…").forEach((l, i) =>
        push(req(l.t, { ...zR, ph: l.ph, before: i ? 0 : extra / 2, req: "15", zone: "addr", rq: "sender" })));
    } else if (st.layout === "corner" && (orgItems.length || agrTop.length || gh) && (addrItems.length || apprItems.length || gh)) {
      const leftItems = [...agrTop, ...orgItems];
      const rightItems = [...apprItems, ...addrItems];
      const lcol = (leftItems.length ? leftItems.map(strip) : (gh ? [blankGhost()] : []));
      const rcol = (rightItems.length ? rightItems.map(strip) : (gh ? [addrGhost()] : []));
      if (logoItem) {
        const orgW = Math.max(40, zone - st.emblem.wMm - 4);
        push({ type: "cols", gap: 4, cols: [
          { w: st.emblem.wMm, items: [logoItem] },
          { w: orgW, items: lcol },
          { w: tw - st.emblem.wMm - orgW - 8, items: rcol }] });
      } else {
        push({ type: "cols", gap: tw - zone * 2, cols: [{ w: zone, items: lcol }, { w: zone, items: rcol }] });
      }
    } else {
      if (agrTop.length) push(...agrTop);
      if (logoItem && orgItems.length) {
        push({ type: "cols", gap: 4, cols: [
          { w: st.emblem.wMm, items: [logoItem] },
          { w: tw - st.emblem.wMm - 4, items: orgItems.map(strip) }] });
      } else {
        if (logoItem) push(logoItem);
        if (orgItems.length) push(...(st.layout === "long"
          ? orgItems.map(x => ({ ...x, align: "center", ...zC }))
          : orgItems.map(x => ({ ...x, ...zL }))));
        else if (gh && !blankHas) push(blankGhost());
      }
      if (apprItems.length) push(...apprItems);
      if (addrItems.length) push(...addrItems);
      else if (gh && !apprItems.length && !addrHas && noPlace(st)) push(addrGhost());
    }

    /* Дата (10), номер (11), ссылка (12), место (13) */
    const d = formatDate(st.date, st.dateStyle);
    const num = st.number ? `№ ${st.number}` : (gh && !personal ? "№" : "");
    const numPh = !st.number;
    const placeT = noPlace(st) ? "" : (st.place || (gh && U.place ? "Место" : ""));
    const placePh = !st.place;
    if (st.layout === "long" && !personal) {
      push(P({ runs: [R(d)], line: 1, keep: true, before: extra, req: "10", zone: "meta", rq: "date",
        tab: [{ pos: tw / 2, text: num, align: "center", ph: numPh }, { pos: tw, text: placeT, align: "right", ph: placePh }] }));
    } else {
      push(P({ runs: [R(d)], line: 1, keep: true, before: extra, req: "10", zone: "meta", rq: "date", ...(personal ? {} : zL),
        tab: [{ pos: personal ? tw : zone, text: num, align: "right", ph: numPh }] }));
    }
    if (U.reply) {
      const t = `На № ${st.replyNumber || "________"}${st.replyDate ? ` от ${formatDate(st.replyDate, st.dateStyle)}` : ""}`;
      push(req(t, { ...(st.layout === "long" ? {} : zL), req: "12", zone: "meta", rq: "reply" }));
    }
    if (!noPlace(st) && U.place && (st.layout !== "long" || personal))
      { if (st.place || gh) push(req(st.place || "Место составления", { ph: !st.place, req: "13", zone: "meta", rq: "place" })); }

    /* Вид документа (09), заголовок (17) */
    const dt = docTypeText(st);
    const titleOn = !!((U.title || st.title) && (st.title || !personal));
    const afterHead = (st.salutation || U.salutation) && !personal ? 0 : extra;   // перед текстом — дополнительный интервал
    if (dt || (gh && !isLetter(st) && st.kind === "other"))
      push(req(dt || "НАИМЕНОВАНИЕ ВИДА ДОКУМЕНТА", { ph: !dt, align: st.layout === "long" || personal ? "center" : "left", bold: st.boldDocType && !!dt, before: extra, after: titleOn ? 0 : afterHead, req: "09", zone: "title", rq: "docType" }));
    if (U.title || st.title) {
      const tl = lns(st.title, true, personal ? "Заголовок (необязательно)" : "Заголовок к тексту — О чём документ");
      if (st.title || !personal) push(...tl.map((l, i) => req(l.t, { align: st.titleCenter ? "center" : "left",
        ...(st.titleCenter ? zC : {}), bold: st.boldTitle && !l.ph, ph: l.ph, before: i ? 0 : extra, after: i === tl.length - 1 ? afterHead : 0, req: i ? "" : "17", zone: "title", rq: "title" })));
    }

    /* Текст (18) */
    if (U.salutation || st.salutation) {
      const sl = lns(st.salutation, true, "Уважаемый Иван Иванович!");
      push(P({ runs: [R(sl[0].t, { ph: sl[0].ph })], line: textLine, before: extra, after: extra, req: "18", zone: "body", rq: "salutation" }));
    }
    let counter = 0;
    const blocks = st.blocks.filter(b => (b.text || "").trim());
    st.blocks.forEach(b => {
      const text = (b.text || "").trim();
      if (!text) { counter = 0; return; }
      const runs = (b.runs && b.runs.length && b.runs.map(r => r.text).join("").trim() === text)
        ? b.runs.map(r => ({ ...r, bold: r.bold || b.bold })) : [R(text, { bold: b.bold })];
      const meta = { zone: "body", rq: "text", block: b.id };
      if (b.type === "h1") {
        counter = 0;
        push(P({ ...meta, runs: runs.map(r => ({ ...r, bold: true })), line: textLine, keep: true, before: extra, after: extra / 2,
          align: st.headingCenter ? "center" : "justify", first: st.headingCenter ? 0 : 12.5, req: "18" }));
      } else if (b.type === "h2") {
        counter = 0;
        push(P({ ...meta, runs: runs.map(r => ({ ...r, bold: true })), line: textLine, keep: true, before: extra / 2, after: 0,
          align: "left", first: 12.5, req: "18" }));
      } else if (b.type === "cmd") {
        counter = 0;
        push(P({ ...meta, runs: runs.map(r => ({ ...r, bold: true })), line: textLine, keep: true, before: extra / 2, after: extra / 2,
          align: "left", first: 0, req: "18" }));
      } else if (b.type === "li") {
        counter = 0;
        push(body([R("– "), ...runs], { ...meta, indL: 7, hang: 7, first: 0, split: true }));
      } else if (b.type === "num") {
        counter = b.n || counter + 1;
        push(body([R(`${counter}. `), ...runs], { ...meta, indL: 9, hang: 9, first: 0, split: true }));
      } else { counter = 0; push(body(runs, { ...meta, split: true })); }
    });
    if (!blocks.length && gh) push(ghost("body", "text", "Вставьте текст документа", { hint: "Ctrl+V — реквизиты распознаются автоматически", big: true }));
    if (U.etiquette || st.etiquette) {
      const el = lns(normalizeEtiquette(st.etiquette), true, "С уважением,");
      push(P({ runs: [R(el[0].t, { ph: el[0].ph })], line: textLine, before: extra, req: "18", zone: "body", rq: "etiquette" }));
    }

    /* Приложения (19) */
    const atts = (st.attachments.items || []).filter(a => a.title || a.pages || a.copies);
    if (st.attachments.on && !noAttMark(st) && (atts.length || st.attachments.namedInText)) {
      const tail = a => [a.bound ? "" : (a.pages ? `на ${a.pages} л.` : ""), a.copies ? `в ${a.copies} экз.` : "", a.firstOnly ? "только в первый адрес." : ""]
        .filter(Boolean).join(" ");
      const A = { zone: "attach", rq: "attach" };
      if (st.attachments.namedInText || (atts.length === 1 && !atts[0].title)) {
        push(req(`Приложение: ${tail(atts[0] || {})}`.trim(), { before: extra, req: "19", ...A }));
      } else if (atts.length === 1) {
        push(req(`Приложение: ${atts[0].title}${tail(atts[0]) ? ` ${tail(atts[0])}` : ""}`, { before: extra, req: "19", ...A }));
      } else {
        push(req(atts.length === 1 ? "Приложение:" : "Приложения:", { before: extra, req: "19", ...A }));
        atts.forEach((a, i) => push(req(`${atts.length > 1 ? `${i + 1}. ` : ""}${a.title}${tail(a) ? ` ${tail(a)}` : ""}`,
          { indL: atts.length > 1 ? 7 : 0, hang: atts.length > 1 ? 7 : 0, keep: i < atts.length - 1, req: "19", ...A })));
      }
    }

    if (st.agreement.on && st.agreement.place === "bottom" && !st.titlePage)
      push(...stampLines(st.agreement, "СОГЛАСОВАНО").map((t, i) => req(t, { before: i ? 0 : extra * 1.5, req: "20", zone: "sign", rq: "agreement" })));

    /* Подпись (22), ЭП (23), МП (24) */
    const sigs = st.signers.filter(s => s.name || s.position || gh);
    const sigLines = s => {
      let pos = lines(s.position);
      if (personal) pos = [];
      if (st.org.position && U.orgPosition && !personal) pos = [];
      if (s.includeOrg && !personal && !(st.org.position && U.orgPosition)) {
        const orgName = st.org.short || lines(st.org.name)[0] || "";
        if (orgName) pos = [...pos, orgName];                 // «Генеральный директор» / «АО «Профиль»» — 5.22
      }
      return pos;
    };
    const SG = { zone: "sign", rq: "signers" };
    const sigItems = (s, w) => {
      const out = [];
      const pos = sigLines(s);
      const nameRaw = normalizeName(s.name);
      const name = nameRaw || (gh ? "И.О. Фамилия" : "");
      const nph = !nameRaw;
      const tabW = w || tw;
      if (personal) {
        out.push(P({ ...SG, runs: [R(formatDate(st.date, st.dateStyle))], line: 1, keep: true, before: extra * 2, req: "22",
          tab: [{ pos: tabW, text: name, align: "right", ph: nph }] }));
      } else if (pos.length) {
        pos.forEach((l, i) => {
          const last = i === pos.length - 1;
          out.push(P({ ...SG, runs: [R(l)], line: 1, keep: true, before: i ? 0 : extra * 2, req: "22",
            tab: last ? [{ pos: tabW, text: name, align: "right", ph: nph }] : null }));
        });
      } else out.push(P({ ...SG, runs: gh && !s.position && !personal ? [R("Должность", { ph: true })] : [], line: 1, keep: true, before: extra * 2, req: "22",
        tab: [{ pos: tabW, text: name, align: "right", ph: nph }] }));
      return out;
    };
    const sigW = s => {
      const nm = normalizeName(s.name);
      const ws = sigLines(s).map(l => measureMm(l, st.font, pt, false));
      const nmW = nm ? measureMm(nm, st.font, pt, false) : 0;
      let w = Math.max(0, ...ws);
      if (ws.length) w = Math.max(w, (ws[ws.length - 1] || 0) + nmW + 6);
      else w = Math.max(w, nmW + 20);
      return w;
    };
    if (!sigs.length && gh) push(ghost("sign", "signers", "Подпись", { hint: "должность · И.О. Фамилия", align: "left", w: tw, before: extra }));
    const sigRuns = [];
    sigs.forEach(s => {
      const g = sigRuns[sigRuns.length - 1];
      if (s.equal && g && g[0].equal) g.push(s); else sigRuns.push([s]);
    });
    sigRuns.forEach(g => {
      if (g.length > 1) {
        const gap2 = 10;
        const need = Math.max(...g.map(sigW), 40);
        const k = Math.max(2, Math.min(g.length, Math.floor((tw + gap2) / (need + gap2))));
        const colW = (tw - gap2 * (k - 1)) / k;
        for (let i = 0; i < g.length; i += k)
          push({ type: "cols", gap: gap2, cols: g.slice(i, i + k).map(s => ({ w: colW, items: sigItems(s, colW) })) });
      } else push(...sigItems(g[0]));
    });

    if (st.ep.on) {
      const l = st.ep.kind === "simple"
        ? lines(st.ep.custom || "Документ подписан простой электронной подписью")
        : ["Документ подписан электронной подписью",
          st.ep.cert ? `Сертификат ${st.ep.cert}` : "",
          st.ep.owner ? `Владелец ${st.ep.owner}` : "",
          (st.ep.from || st.ep.to) ? `Действителен с ${formatDate(st.ep.from, "digits")} по ${formatDate(st.ep.to, "digits")}` : "",
          st.ep.signedAt ? `Дата и время подписания ${st.ep.signedAt.replace("T", " ")}` : ""].filter(Boolean);
      push({ type: "stamp", lines: l, pt: pt - 3, wMm: Math.min(100, tw), before: extra, req: "23", zone: "sign", rq: "ep" });
    }
    if (st.seal) push(req("МП", { before: extra, req: "24", zone: "sign", rq: "seal" }));

    /* Визы (21), заверение копии (26), «в дело» (30), исполнитель (25) */
    const MK = (rq, o = {}) => ({ zone: "marks", rq, ...o });
    st.visas.forEach(v => {
      if (v.remarks) push(req("Замечания прилагаются.", { before: extra * 1.5, req: "21", ...MK("visas") }));
      lines(v.position).forEach((t, i) => push(req(t, { before: i ? 0 : (v.remarks ? 0 : extra * 1.5), req: "21", ...MK("visas") })));
      push(P({ ...MK("visas"), runs: [R("__________")], line: 1, keep: true, req: "21", tab: [{ pos: tw, text: normalizeName(v.name), align: "right" }] }));
      if (v.date) push(req(formatDate(v.date, "digits"), { req: "21", ...MK("visas") }));
    });
    if (st.copyCert.on) {
      push(req("Верно", { before: extra * 1.5, req: "26", ...MK("copyCert") }));
      lines(st.copyCert.position).forEach(t => push(req(t, { req: "26", ...MK("copyCert") })));
      push(P({ ...MK("copyCert"), runs: [R("__________")], line: 1, keep: true, req: "26", tab: [{ pos: tw, text: normalizeName(st.copyCert.name), align: "right" }] }));
      if (st.copyCert.date) push(req(formatDate(st.copyCert.date, "digits"), { req: "26", ...MK("copyCert") }));
      if (st.copyCert.storage) push(req(`Подлинник документа находится в ${st.copyCert.storage}${st.copyCert.fileNo ? ` в деле № ${st.copyCert.fileNo}` : ""}${st.copyCert.year ? ` за ${st.copyCert.year} год` : ""}`, { req: "26", ...MK("copyCert") }));
    }
    if (st.toFile.on) {
      push(req(`В дело № ${st.toFile.no || "____"}${st.toFile.year ? ` за ${st.toFile.year} г.` : ""}`, { before: extra * 1.5, req: "30", ...MK("toFile") }));
      lines(st.toFile.position).forEach(t => push(req(t, { req: "30", ...MK("toFile") })));
      push(P({ ...MK("toFile"), runs: [R("__________")], line: 1, keep: true, req: "30" }));
      if (st.toFile.date) push(req(formatDate(st.toFile.date, "digits"), { req: "30", ...MK("toFile") }));
    }
    const execText = st.executor.on ? [
      [st.executor.fio, st.executor.unit, st.executor.position].filter(Boolean).join(", "),
      [st.executor.phone, st.executor.email].filter(Boolean).join(", ")
    ].filter(Boolean) : [];
    if (st.executor.on && !execText.length && gh) execText.push("Исполнитель: ФИО, телефон");
    if (execText.length && !st.executor.asFooter)
      execText.forEach((t, i) => push(req(t, { pt: pt - 2, before: i ? 0 : extra * 2, req: "25", ph: !st.executor.fio && !st.executor.phone, ...MK("executor") })));

    if (gh) push(ghost("marks", "more", "Добавить реквизит", { hint: "приложение · согласование · визы · исполнитель…", compact: true, before: extra }));

    /* Первые листы приложений (5.19) */
    if (st.attachments.sheets && st.attachments.items.length) {
      const refType = docTypeText(st);
      const refKind = refType ? (ATT_REF_BY_TYPE[refType] || refType.toLowerCase()) : "";
      const refOrg = st.org.short || lines(st.org.name)[0] || "";
      st.attachments.items.filter(a => a.title || a.pages || a.copies).forEach((a, i) => {
        push({ type: "pagebreak" });
        const ref = [`Приложение № ${i + 1}`];
        if (refKind || refOrg) ref.push(`к ${[refKind, refOrg].filter(Boolean).join(" ")}`);
        const third = [st.date ? `от ${formatDate(st.date, "words")}` : (st.number ? "от ________" : ""),
          st.number ? `№ ${st.number}` : ""].filter(Boolean).join(" ");
        if (third) ref.push(third);
        ref.forEach(t => push(req(t, { ...zR, align: "left", req: "19", zone: "attach", rq: "attach" })));
        if (a.title) push(P({ runs: [R(a.title)], align: "center", ...zC, bold: st.boldTitle, before: extra * 4, keep: true, zone: "attach", rq: "attach" }));
      });
    }

    return {
      page: { W, H, mL, mR, mT, mB, header: 10, footer: 10, tw },
      font: { family: st.font, pt, line: textLine },
      items,
      header: { number: st.numbering, emblem: emblemTop ? st.emblem : null, control: st.control },
      footer: { qr: st.qr || null, executor: st.executor.on && st.executor.asFooter ? execText : [], executorPt: pt - 2 },
      extra
    };
  }

  const api = { buildLayout };
  if (G) G.layout = api; else module.exports = api;
})();
