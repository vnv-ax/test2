/* ГОСТРУКТОР · app.js — интерфейс: лист А4 с нажимаемыми полями, поповеры реквизитов, умная вставка */
(function () {
  const { model: M, smart: S, layout: LY, preview: PV, docx: DX } = window.GS;
  const { esc, uid } = M;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const getPath = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
  const setPath = (o, p, v) => { const k = p.split("."); const last = k.pop(); const t = k.reduce((a, x) => (a[x] = a[x] ?? {}), o); t[last] = v; };

  const ic = d => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
  const I = {
    chev: ic('<path d="m9 6 6 6-6 6"/>'), x: ic('<path d="M6 6l12 12M18 6 6 18"/>'), up: ic('<path d="M12 19V5m-6 6 6-6 6 6"/>'),
    down: ic('<path d="M12 5v14m6-6-6 6-6-6"/>'), plus: ic('<path d="M12 5v14M5 12h14"/>')
  };

  /* ——— хранилище ——— */
  const KEY = "gostructor:v1", DKEY = "gostructor:dict";
  let db = { docs: [], current: null, theme: "auto", side: true };
  let dict = { orgs: [], signers: [] };
  let st = null;               // состояние открытого документа
  let L = null;
  const hist = []; let histIdx = -1;

  function load() {
    try { const j = JSON.parse(localStorage.getItem(KEY) || "null"); if (j && Array.isArray(j.docs)) db = Object.assign(db, j); } catch {}
    try { const j = JSON.parse(localStorage.getItem(DKEY) || "null"); if (j) dict = Object.assign(dict, j); } catch {}
    db.docs = db.docs.map(d => ({ id: d.id || uid(), updated: d.updated || Date.now(), state: M.migrate(d.state) }));
    if (!db.docs.length) { const d = { id: uid(), updated: Date.now(), state: M.defaultState("letter") }; db.docs.push(d); db.current = d.id; }
    if (!db.docs.find(d => d.id === db.current)) db.current = db.docs[0].id;
  }
  let saveT = 0, saveFail = false;
  function persist(now) {
    clearTimeout(saveT);
    const run = () => {
      try {
        const cur = db.docs.find(d => d.id === db.current); if (cur) { cur.state = st; cur.updated = Date.now(); }
        localStorage.setItem(KEY, JSON.stringify(db));
        $("#stSaved").textContent = "Сохранено на этом устройстве"; saveFail = false;
      } catch (e) { $("#stSaved").textContent = "Не удалось сохранить (память браузера)"; if (!saveFail) toast("Не хватает места для сохранения — выгрузите набор в файл", "err"); saveFail = true; }
    };
    now ? run() : (saveT = setTimeout(run, 450));
  }
  const saveDict = () => { try { localStorage.setItem(DKEY, JSON.stringify(dict)); } catch {} };

  /* ——— история (Ctrl+Z) ——— */
  function snap() { const s = JSON.stringify(st); if (hist[histIdx] === s) return; hist.length = histIdx + 1; hist.push(s); if (hist.length > 80) hist.shift(); histIdx = hist.length - 1; }
  function undo() { if (histIdx <= 0) return toast("Нечего отменять"); histIdx--; st = M.migrate(JSON.parse(hist[histIdx])); afterReplace(); }
  function redo() { if (histIdx >= hist.length - 1) return; histIdx++; st = M.migrate(JSON.parse(hist[histIdx])); afterReplace(); }
  function afterReplace() { bindCurrent(); render(true); rebuildPop(); renderDocs(); persist(); }
  let snapT = 0; const snapSoon = () => { clearTimeout(snapT); snapT = setTimeout(snap, 500); };

  /* ——— тост ——— */
  let toastT = 0;
  function toast(msg, kind = "", action) {
    const t = $("#toast"); t.className = `toast on ${kind}`; t.innerHTML = `<span>${esc(msg)}</span>`;
    if (action) { const b = document.createElement("button"); b.textContent = action.label; b.onclick = () => { action.run(); t.classList.remove("on"); }; t.appendChild(b); }
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), action ? 7000 : 3200);
  }

  /* ——— работа с документом ——— */
  const stage = () => $("#stage");
  const hasText = () => st.blocks.some(b => (b.text || "").trim());
  const isBlank = () => !hasText() && !st.title && !st.org.name && !st.addressees.length && !st.signers.length;

  function bindCurrent() { const d = db.docs.find(x => x.id === db.current); d.state = st; }
  function setKind(s, kind) {
    const old = s.use || {}, u = M.defaultUse(kind);
    ["orgName", "orgUnit", "orgPosition", "orgInfo", "formCode", "access", "reply", "salutation", "etiquette"].forEach(k => { u[k] = !!old[k]; });
    if (s.title) u.title = true;
    s.kind = kind; s.layout = kind === "letter" ? "corner" : "long"; s.use = u;
    if (kind !== "other") s.docType = "";
  }

  /* ——— отрисовка листа ——— */
  let zoomMode = "fit", zoomVal = 1, rt = 0;
  function render(now) {
    clearTimeout(rt);
    const go = () => {
      L = LY.buildLayout(st, { ghosts: true });
      const st2 = stage(); const top = st2.scrollTop;
      const res = PV.renderPages(st2, L, st, { guides: !!st.guides });
      applyZoom(res.inner);
      st2.scrollTop = top;
      $("#stPages").textContent = `Листов: ${res.pages}`;
      $("#stWords").textContent = `Слов: ${M.wordCount(st.blocks.map(b => b.text).join(" "))}`;
      markActive(); updateChk();
      $("#kind").value = st.kind;
    };
    now ? go() : (rt = setTimeout(go, 110));
  }
  function applyZoom(inner) {
    inner = inner || $(".pg-inner"); if (!inner) return;
    if (zoomMode === "fit") {
      const avail = stage().clientWidth - (window.innerWidth <= 900 ? 16 : 56);
      zoomVal = Math.max(0.3, Math.min(1.0, avail / (210 * 96 / 25.4)));
    }
    inner.style.zoom = String(zoomVal);
    $("#zVal").textContent = `${Math.round(zoomVal * 100)}%`;
  }
  function setZoom(z) { zoomMode = "manual"; zoomVal = Math.max(0.3, Math.min(2, z)); applyZoom(); if (pop.open) placePop(); }

  /* ——— список документов ——— */
  function renderDocs() {
    const q = ($("#q").value || "").trim().toLowerCase();
    const list = [...db.docs].sort((a, b) => b.updated - a.updated).filter(d => {
      if (!q) return true; const s = d.state;
      return (M.docName(s) + " " + s.org.name + " " + s.blocks.map(b => b.text).join(" ")).toLowerCase().includes(q);
    });
    $("#docs").innerHTML = list.map(d => {
      const s = d.state, first = (s.blocks.find(b => (b.text || "").trim()) || {}).text || "";
      return `<button class="doc${d.id === db.current ? " on" : ""}" data-doc="${d.id}"><span class="t">${esc(M.docName(s))}</span>
        <span class="m"><span>${esc(M.KIND_SHORT[s.kind] || "Документ")}</span><span>${esc(M.formatDate(s.date, "digits"))}</span><span>${esc(first.slice(0, 40))}</span></span>
        <span class="x" data-del="${d.id}" title="Удалить" role="button">${I.x}</span></button>`;
    }).join("") || `<div class="docs-empty">Ничего не найдено</div>`;
  }
  function openDoc(id) {
    persist(true);
    db.current = id; st = db.docs.find(d => d.id === id).state; hist.length = 0; histIdx = -1; snap();
    closePop(); render(true); renderDocs(); persist(true); stage().scrollTop = 0;
    document.getElementById("app").classList.remove("side-open");
  }
  function newDoc(kind = "letter", state) {
    persist(true);
    const d = { id: uid(), updated: Date.now(), state: state || M.defaultState(kind) };
    db.docs.push(d); openDoc(d.id);
  }
  function deleteDoc(id) {
    const i = db.docs.findIndex(d => d.id === id); if (i < 0) return;
    const removed = db.docs.splice(i, 1)[0];
    if (!db.docs.length) db.docs.push({ id: uid(), updated: Date.now(), state: M.defaultState("letter") });
    if (db.current === id) { db.current = db.docs[0].id; st = db.docs[0].state; hist.length = 0; histIdx = -1; snap(); closePop(); render(true); }
    renderDocs(); persist(true);
    toast("Документ удалён", "", { label: "Вернуть", run: () => { db.docs.push(removed); renderDocs(); persist(true); } });
  }

  /* ——— умная вставка ——— */
  function applyText(text, { forceReplace = false } = {}) {
    const parsed = S.parseDocument(text);
    if (!parsed.blocks.length && !parsed.found.length) { toast("Нечего вставлять — текст пуст", "err"); return; }
    const before = JSON.stringify(st);
    const empty = isBlank() || forceReplace;
    if (empty) {
      st = S.applyParsed(st, parsed);
    } else {
      st.blocks = [...st.blocks, ...parsed.blocks];
    }
    bindCurrent(); snap(); render(true); renderDocs(); persist(); rebuildPop();
    const undoAct = { label: "Отменить", run: () => { st = M.migrate(JSON.parse(before)); afterReplace(); snap(); } };
    if (!empty) toast(`Добавлено блоков: ${parsed.blocks.length}`, "", undoAct);
    else if (parsed.found.length) toast(`Распознано: ${parsed.found.join(", ")}`, "", undoAct);
    else toast("Текст вставлен. Реквизиты добавляйте нажатием на поля листа", "", undoAct);
  }
  async function pasteFromClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      if (t && t.trim()) return applyText(t);
      toast("Буфер обмена пуст", "err");
    } catch { openText(true); toast("Нажмите Ctrl+V (⌘V) — текст появится в редакторе"); }
  }
  document.addEventListener("paste", e => {
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    let text = e.clipboardData?.getData("text/plain") || "";
    if (!text.trim()) { const html = e.clipboardData?.getData("text/html"); if (html) text = M.blocksToText(M.blocksFromHTML(html)); }
    if (!text.trim()) return;
    e.preventDefault(); applyText(text);
  });

  /* ——— поповер ——— */
  const pop = { open: false, kind: "", key: "", anchor: null, focus: "", openSet: new Set() };
  const popEl = () => $("#pop");
  function closePop() { pop.open = false; popEl().hidden = true; markActive(); $$(".ibtn.on").forEach(b => b.classList.remove("on")); }
  function markActive() {
    $$(".is-active").forEach(n => n.classList.remove("is-active"));
    if (pop.open && pop.kind === "zone") {
      $$(`.pg [data-zone="${pop.key}"]`).forEach(n => { if (!pop.focus || n.dataset.rq === pop.focus) n.classList.add("is-active"); });
    }
  }
  function openPop(kind, key, anchor, focus = "") {
    pop.kind = kind; pop.key = key; pop.anchor = anchor || null; pop.focus = focus; pop.open = true;
    if (focus) pop.openSet.add(focus);
    $$(".ibtn.on").forEach(b => b.classList.remove("on"));
    const btn = { fmt: "#btnFmt", chk: "#btnChk", add: "#btnAdd" }[kind]; if (btn) $(btn).classList.add("on");
    rebuildPop(); popEl().hidden = false; placePop(); markActive();
    const fi = $("#pop .rq.focus .in, #pop .rq.focus textarea") || $("#pop .txt"); if (fi && kind !== "chk") fi.focus({ preventScroll: true });
    const f = $("#pop .rq.focus"); if (f) f.scrollIntoView({ block: "nearest" });
  }
  function placePop() {
    const p = popEl(); if (!pop.open) return;
    p.classList.toggle("drawer", pop.kind === "text");
    if (pop.kind === "text" || window.innerWidth <= 900) { p.style.left = p.style.top = p.style.right = p.style.bottom = ""; return; }
    let a = pop.anchor && document.body.contains(pop.anchor) ? pop.anchor : $(`.pg [data-zone="${pop.key}"]`);
    const w = p.offsetWidth || 380, h = p.offsetHeight || 400, vw = innerWidth, vh = innerHeight;
    let x, y;
    if (pop.kind === "fmt" || pop.kind === "chk" || pop.kind === "add" || !a) { x = vw - w - 16; y = 58; }
    else {
      const r = a.getBoundingClientRect();
      const pg = a.closest(".pg")?.getBoundingClientRect() || r;
      x = pg.right + 14; if (x + w > vw - 12) x = pg.left - w - 14; if (x < 12) x = Math.max(12, vw - w - 16);
      y = r.top - 8;
    }
    y = Math.max(54, Math.min(y, vh - h - 12));
    p.style.left = `${Math.round(x)}px`; p.style.top = `${Math.round(y)}px`; p.style.right = "auto"; p.style.bottom = "auto";
  }
  window.addEventListener("resize", () => { applyZoom(); placePop(); });

  /* ——— разметка полей ——— */
  const F = (l, p, o = {}) => `<label class="f"><span>${l}</span><input class="in" data-b="${p}" type="${o.type || "text"}" value="${esc(getPath(st, p) ?? "")}" placeholder="${esc(o.ph || "")}"${o.dis ? " disabled" : ""}></label>`;
  const TA = (l, p, o = {}) => `<label class="f"><span>${l}</span><textarea class="in" data-b="${p}" rows="${o.rows || 2}" placeholder="${esc(o.ph || "")}">${esc(getPath(st, p) ?? "")}</textarea></label>`;
  const SEL = (l, p, opts, o = {}) => `<label class="f"><span>${l}</span><select class="in" data-b="${p}"${o.num ? ' data-t="num"' : ""}>${opts.map(x => `<option value="${esc(x[0])}"${String(x[0]) === String(getPath(st, p)) ? " selected" : ""}>${esc(x[1])}</option>`).join("")}</select></label>`;
  const SEG = (l, p, opts) => `<div class="f"><span>${l}</span><div class="seg" data-seg="${p}">${opts.map(x => `<button type="button" data-v="${esc(x[0])}"${String(x[0]) === String(getPath(st, p)) ? ' class="on"' : ""}>${esc(x[1])}</button>`).join("")}</div></div>`;
  const TG = (l, p, hint = "") => `<label class="tg"><span class="sw"><input type="checkbox" data-b="${p}" data-t="bool"${getPath(st, p) ? " checked" : ""}><i></i></span><span>${l}${hint ? `<i>${hint}</i>` : ""}</span></label>`;
  const RNG = (l, p, min, max, step, unit) => `<div class="f"><span>${l}</span><div class="rng"><input type="range" data-b="${p}" data-t="num" min="${min}" max="${max}" step="${step}" value="${getPath(st, p) ?? min}"><b>${getPath(st, p) ?? min}${unit}</b></div></div>`;
  const LI = (list, id, k, v, o = {}) => o.area
    ? `<textarea class="in" rows="${o.rows || 2}" data-list="${list}" data-id="${id}" data-k="${k}" placeholder="${esc(o.ph || "")}">${esc(v ?? "")}</textarea>`
    : `<input class="in" type="${o.type || "text"}" data-list="${list}" data-id="${id}" data-k="${k}" value="${esc(v ?? "")}" placeholder="${esc(o.ph || "")}">`;
  const LTG = (list, id, k, v, l, hint = "") => `<label class="tg"><span class="sw"><input type="checkbox" data-list="${list}" data-id="${id}" data-k="${k}"${v ? " checked" : ""}><i></i></span><span>${l}${hint ? `<i>${hint}</i>` : ""}</span></label>`;
  const itemHead = (list, id, label) => `<div class="item-h"><b>${esc(label)}</b><button class="mini" data-move="${list}:${id}:-1" title="Выше">${I.up}</button><button class="mini" data-move="${list}:${id}:1" title="Ниже">${I.down}</button><button class="mini d" data-del-item="${list}:${id}" title="Удалить">${I.x}</button></div>`;
  const stampForm = k => {
    const c = st[k];
    const words = k === "approval" ? ["УТВЕРЖДЕНО", "УТВЕРЖДЕН", "УТВЕРЖДЕНА", "УТВЕРЖДЕНЫ"] : ["СОГЛАСОВАНО", "СОГЛАСОВАН", "СОГЛАСОВАНА", "СОГЛАСОВАНЫ"];
    return `${SEG("Кем", `${k}.kind`, [["person", "Должностным лицом"], ["document", "Документом"], ["board", "Органом"]])}
      ${c.kind !== "person" ? SEL("Слово (по виду документа)", `${k}.word`, words.map(w => [w, w])) : ""}
      ${c.kind === "person" ? `${TA("Должность", `${k}.position`, { rows: 2 })}<div class="g2">${F("И.О. Фамилия", `${k}.name`)}${F("Дата", `${k}.date`, { type: "date" })}</div>` : ""}
      ${c.kind === "document" ? `<div class="g2">${F("Вид (твор. падеж)", `${k}.docKind`, { ph: "приказом" })}${F("Организация", `${k}.org`)}</div><div class="g2">${F("Дата", `${k}.docDate`, { type: "date" })}${F("Номер", `${k}.docNumber`)}</div>` : ""}
      ${c.kind === "board" ? `${TA("Орган", `${k}.board`, { ph: "Советом директоров АО «Профиль»" })}<div class="g2">${F("Дата протокола", `${k}.protDate`, { type: "date" })}${F("№ протокола", `${k}.protNumber`)}</div>` : ""}`;
  };

  /* ——— каталог реквизитов ———
     n — номер по ГОСТ, opt — необязательный (есть переключатель), on/set — состояние, body — форма. */
  const useReq = flag => ({ opt: true, on: s => !!s.use[flag], set: (s, v) => { s.use[flag] = v; } });
  const personal = () => M.isPersonalDoc(st);
  const REQS = {
    emblem: { n: "01–03", t: "Герб · эмблема · товарный знак", d: "Изображение на бланке", zone: "blank", opt: true, on: s => !!s.emblem, set: (s, v) => { if (!v) s.emblem = null; },
      body: s => !s.emblem ? "" : `${SEG("Тип", "emblem.type", [["herb", "Герб"], ["emblem", "Эмблема"], ["tm", "Товарный знак"]])}
        ${SEG("Размещение", "emblem.place", (s.emblem.type || "emblem") === "tm" ? [["center", "По центру сверху"], ["left", "Слева у названия"]] : [["center", "По центру сверху"]])}
        ${RNG("Ширина", "emblem.wMm", 8, 45, 1, " мм")}<div class="row"><button class="btn sm" data-act="emblem">Заменить изображение</button></div>
        <p class="note">На бланке — один из реквизитов. Герб и эмблему одновременно использовать нельзя (5.1).</p>` },
    orgName: { n: "05", t: "Организация", d: "Наименование на бланке", zone: "blank", ...useReq("orgName"),
      body: s => `${dict.orgs.length ? `<div class="chips">${dict.orgs.map((o, i) => `<span class="chip" data-org="${i}">${esc(o.label)}<x data-org-del="${i}">✕</x></span>`).join("")}</div>` : ""}
        ${TA("Полное наименование", "org.name", { rows: 2, ph: "Общество с ограниченной ответственностью\n«Северный проектный институт»" })}
        <div class="g2">${F("Сокращённое", "org.short", { ph: "ООО «СПИ»" })}${F("Вышестоящая", "org.parent")}</div>
        <div class="row"><button class="btn sm" data-act="saveOrg">★ Запомнить организацию</button></div>` },
    orgUnit: { n: "06", t: "Структурное подразделение", zone: "blank", ...useReq("orgUnit"), body: () => TA("Подразделение", "org.unit", { rows: 1 }) },
    orgPosition: { n: "07", t: "Должность руководителя", d: "Бланк должностного лица", zone: "blank", ...useReq("orgPosition"), body: () => F("Должность", "org.position", { ph: "Генеральный директор" }) },
    orgInfo: { n: "08", t: "Справочные данные", d: "Адрес, телефон, e-mail, ОГРН, ИНН/КПП", zone: "blank", ...useReq("orgInfo"), body: () => TA("Справочные данные", "org.info", { rows: 3, ph: "125167, г. Москва, ул. Образцова, д. 12\nтел. +7 (495) 000-00-00, e-mail: info@org.ru\nОКПО …; ОГРН …; ИНН/КПП …" }) },
    control: { n: "29", t: "Отметка «Контроль»", zone: "blank", opt: true, on: s => !!s.control, set: (s, v) => { s.control = v; }, body: () => "" },

    formCode: { n: "04", t: "Код формы документа", d: "Например, по ОКУД", zone: "addr", ...useReq("formCode"), body: () => F("Код формы", "formCode", { ph: "Форма по ОКУД 0211151" }) },
    access: { n: "14", t: "Гриф ограничения доступа", zone: "addr", ...useReq("access"), body: () => `<div class="g2">${F("Гриф", "access.text", { ph: "Коммерческая тайна" })}${F("Экз. №", "access.copy")}</div>` },
    addressee: { n: "15", t: "Адресат", d: "Не более четырёх", zone: "addr",
      body: s => `<div class="chips"></div>${s.addressees.map((a, i) => `<div class="item">${itemHead("addressees", a.id, `Адресат ${i + 1}`)}
        ${LI("addressees", a.id, "lines", a.lines, { area: true, rows: 3, ph: "Директору ООО «Северный проектный институт»\nСмирнову А.В." })}
        ${LI("addressees", a.id, "address", a.address, { area: true, rows: 2, ph: "Почтовый адрес (если нужен)" })}</div>`).join("")}
        <div class="row"><button class="btn sm" data-add="addressees">${I.plus} Адресат</button></div>
        <p class="note">Должность — в дательном падеже, затем И.О. Фамилия. Организация — в именительном. Слово «Копия» не пишется (5.15).</p>` },
    sender: { n: "15", t: "От кого", d: "Заявитель — для заявления и жалобы", zone: "addr", ...useReq("sender"), vis: () => personal(),
      body: () => TA("Заявитель", "sender", { rows: 3, ph: "от Сидоровой Анны Ивановны,\nпроживающей по адресу: …" }) },
    approval: { n: "16", t: "Гриф утверждения", d: "УТВЕРЖДАЮ", zone: "addr", opt: true, on: s => s.approval.on, set: (s, v) => { s.approval.on = v; }, body: () => stampForm("approval") },

    date: { n: "10", t: "Дата документа", zone: "meta", body: () => `${F("Дата", "date", { type: "date" })}${SEG("Вид записи", "dateStyle", [["words", "05 июня 2026 г."], ["digits", "05.06.2026"]])}` },
    number: { n: "11", t: "Регистрационный номер", zone: "meta", body: () => F("Номер", "number", { ph: "04-17/128" }) },
    reply: { n: "12", t: "Ссылка на входящий", d: "На № … от …", zone: "meta", ...useReq("reply"), vis: () => !personal(), body: () => `<div class="g2">${F("На №", "replyNumber")}${F("от", "replyDate", { type: "date" })}</div>` },
    place: { n: "13", t: "Место составления", zone: "meta", ...useReq("place"), vis: () => !M.noPlace(st) && !personal(), body: () => F("Город", "place", { ph: "Москва" }) },

    docType: { n: "09", t: "Вид документа", zone: "title",
      body: s => `<label class="f"><span>Вид</span><select class="in" data-b="kind">${M.KINDS.map(k => `<option value="${k[0]}"${k[0] === s.kind ? " selected" : ""}>${k[1]}</option>`).join("")}</select></label>
        ${s.kind === "other" ? F("Наименование", "docType", { ph: "СПРАВКА" }) : ""}
        <p class="note">${s.kind === "letter" ? "На деловых письмах наименование вида не указывается (5.9)." : "Указывается под реквизитами составителя (5.9); регистр стандарт не задаёт — по умолчанию прописные."}</p>` },
    title: { n: "17", t: "Заголовок к тексту", d: "О чём документ — «О …»", zone: "title", ...useReq("title"), body: () => TA("Заголовок", "title", { rows: 2, ph: "О предоставлении копии акта проверки" }) },

    salutation: { n: "18", t: "Обращение", zone: "body", ...useReq("salutation"), vis: () => !personal(), body: () => F("Обращение", "salutation", { ph: "Уважаемый Иван Иванович!" }) },
    text: { n: "18", t: "Текст документа", zone: "body", body: () => `<div class="row"><button class="btn primary" data-act="text">Редактировать текст</button></div>
      <p class="note">Каждая строка — абзац. «#» — заголовок, «1.» — пункт, «-» — список. Строка ПРОПИСНЫМИ с двоеточием (ПРИКАЗЫВАЮ:) — распорядительное слово.</p>` },
    etiquette: { n: "18", t: "Этикетная фраза", zone: "body", ...useReq("etiquette"), vis: () => !personal(), body: () => F("Фраза", "etiquette", { ph: "С уважением," }) },

    attach: { n: "19", t: "Приложения", d: "Отметка о приложении", zone: "attach", opt: true, on: s => s.attachments.on, set: (s, v) => { s.attachments.on = v; },
      body: s => `${M.noAttMark(s) ? `<p class="note warn">У приказов, положений, договоров, планов и отчётов отметка не оформляется (5.19) — включите «Первый лист приложения».</p>` : ""}
        ${TG("Приложение названо в тексте", "attachments.namedInText", "тогда — «Приложение: на 2 л. в 1 экз.»")}
        ${s.attachments.items.map((a, i) => `<div class="item">${itemHead("att", a.id, `Приложение ${i + 1}`)}
          ${LI("att", a.id, "title", a.title, { ph: "Название документа-приложения" })}
          <div class="g2">${LI("att", a.id, "pages", a.pages, { ph: "Листов" })}${LI("att", a.id, "copies", a.copies, { ph: "Экземпляров" })}</div>
          ${LTG("att", a.id, "firstOnly", a.firstOnly, "Только в первый адрес")}${LTG("att", a.id, "bound", a.bound, "Сброшюровано")}</div>`).join("")}
        <div class="row"><button class="btn sm" data-add="att">${I.plus} Приложение</button></div>
        ${TG("Первый лист приложения", "attachments.sheets", "«Приложение N к …» в правом верхнем углу")}` },

    signers: { n: "22", t: "Подпись", d: "Должность · И.О. Фамилия", zone: "sign",
      body: s => `${dict.signers.length ? `<div class="chips">${dict.signers.map((o, i) => `<span class="chip" data-signer="${i}">${esc(o.label)}<x data-signer-del="${i}">✕</x></span>`).join("")}</div>` : ""}
        ${s.signers.map((g, i) => `<div class="item">${itemHead("signers", g.id, `Подписант ${i + 1}`)}
          ${personal() ? "" : LI("signers", g.id, "position", g.position, { ph: "Генеральный директор" })}
          ${LI("signers", g.id, "name", g.name, { ph: "Петров Пётр Петрович → П.П. Петров" })}
          ${personal() ? "" : LTG("signers", g.id, "includeOrg", g.includeOrg, "Добавить организацию в должность", "документ не на бланке (5.22)")}
          ${personal() ? "" : LTG("signers", g.id, "equal", g.equal, "Равные должности — в один ряд")}</div>`).join("")}
        <div class="row"><button class="btn sm" data-add="signers">${I.plus} Подписант</button><button class="btn sm" data-act="saveSigner">★ Запомнить</button></div>` },
    ep: { n: "23", t: "Электронная подпись", zone: "sign", opt: true, on: s => s.ep.on, set: (s, v) => { s.ep.on = v; },
      body: s => `${SEG("Вид", "ep.kind", [["uq", "Усил. квалиф."], ["un", "Усил. неквалиф."], ["simple", "Простая"]])}
        ${s.ep.kind === "simple" ? TA("Текст отметки", "ep.custom", { rows: 2 }) : `${F("№ сертификата", "ep.cert")}${F("Владелец", "ep.owner")}<div class="g2">${F("Действителен с", "ep.from", { type: "date" })}${F("по", "ep.to", { type: "date" })}</div>${F("Дата и время подписания", "ep.signedAt", { type: "datetime-local" })}`}` },
    seal: { n: "24", t: "Место печати «МП»", zone: "sign", opt: true, on: s => s.seal, set: (s, v) => { s.seal = v; }, body: () => "" },
    agreement: { n: "20", t: "Гриф согласования", d: "СОГЛАСОВАНО", zone: "sign", opt: true, on: s => s.agreement.on, set: (s, v) => { s.agreement.on = v; },
      body: () => `${stampForm("agreement")}${SEG("Место", "agreement.place", [["top", "Левый верхний угол"], ["bottom", "Под текстом"]])}` },

    executor: { n: "25", t: "Исполнитель", d: "ФИО и телефон", zone: "marks", opt: true, on: s => s.executor.on, set: (s, v) => { s.executor.on = v; },
      body: () => `${F("ФИО полностью", "executor.fio")}<div class="g2">${F("Подразделение", "executor.unit")}${F("Должность", "executor.position")}</div><div class="g2">${F("Телефон", "executor.phone")}${F("E-mail", "executor.email")}</div>${TG("В нижнем колонтитуле", "executor.asFooter", "только на последнем листе, кегль на 2 пт меньше (5.25)")}` },
    visas: { n: "21", t: "Визы согласования", zone: "marks", opt: true, on: s => s.visas.length > 0, set: (s, v) => { if (v && !s.visas.length) s.visas.push({ id: uid(), position: "", name: "", date: "", remarks: false }); if (!v) s.visas = []; },
      body: s => `${s.visas.map((v, i) => `<div class="item">${itemHead("visas", v.id, `Виза ${i + 1}`)}
        ${LI("visas", v.id, "position", v.position, { ph: "Начальник юридического отдела" })}
        <div class="g2">${LI("visas", v.id, "name", v.name, { ph: "И.О. Фамилия" })}${LI("visas", v.id, "date", v.date, { type: "date" })}</div>
        ${LTG("visas", v.id, "remarks", v.remarks, "Замечания прилагаются")}</div>`).join("")}
        <div class="row"><button class="btn sm" data-add="visas">${I.plus} Виза</button></div>` },
    copyCert: { n: "26", t: "Заверение копии", d: "«Верно»", zone: "marks", opt: true, on: s => s.copyCert.on, set: (s, v) => { s.copyCert.on = v; },
      body: () => `<div class="g2">${F("Должность", "copyCert.position")}${F("И.О. Фамилия", "copyCert.name")}</div><div class="g2">${F("Дата", "copyCert.date", { type: "date" })}${F("Где подлинник", "copyCert.storage")}</div><div class="g2">${F("Дело №", "copyCert.fileNo")}${F("За год", "copyCert.year")}</div>` },
    toFile: { n: "30", t: "Отметка «В дело»", zone: "marks", opt: true, on: s => s.toFile.on, set: (s, v) => { s.toFile.on = v; },
      body: () => `<div class="g2">${F("Дело №", "toFile.no")}${F("За год", "toFile.year")}</div><div class="g2">${F("Должность", "toFile.position")}${F("Дата", "toFile.date", { type: "date" })}</div>` },
    qr: { n: "31", t: "Штрих-код / QR", d: "Правый нижний угол первого листа", zone: "marks", opt: true, on: s => !!s.qr, set: (s, v) => { if (!v) s.qr = null; },
      body: s => s.qr ? `${RNG("Ширина", "qr.wMm", 10, 35, 1, " мм")}<div class="row"><button class="btn sm" data-act="qr">Заменить изображение</button></div>` : "" }
  };
  const ZONES = {
    blank: { t: "Бланк организации", r: ["emblem", "orgName", "orgUnit", "orgPosition", "orgInfo", "control"] },
    addr: { t: "Адресат и грифы", r: ["addressee", "sender", "approval", "formCode", "access"] },
    meta: { t: "Дата и номер", r: ["date", "number", "reply", "place"] },
    title: { t: "Вид и заголовок", r: ["docType", "title"] },
    body: { t: "Текст", r: ["salutation", "text", "etiquette"] },
    attach: { t: "Приложения", r: ["attach"] },
    sign: { t: "Подпись и согласование", r: ["signers", "ep", "seal", "agreement"] },
    marks: { t: "Отметки", r: ["executor", "visas", "copyCert", "toFile", "qr"] }
  };
  const GROUPS = [["Бланк", ["emblem", "orgName", "orgUnit", "orgPosition", "orgInfo", "control"]], ["Шапка", ["addressee", "formCode", "access", "approval", "sender", "reply", "place"]],
    ["Текст", ["title", "salutation", "etiquette", "attach"]], ["Подпись", ["ep", "seal", "agreement"]], ["Отметки", ["executor", "visas", "copyCert", "toFile", "qr"]]];

  const rqVisible = id => !REQS[id].vis || REQS[id].vis(st);
  function rqHTML(id) {
    const r = REQS[id]; if (!rqVisible(id)) return "";
    const on = r.opt ? r.on(st) : true;
    const open = r.opt ? (on && pop.openSet.has(id)) : !pop.openSet.has("!" + id);
    const body = on && open ? r.body(st) : "";
    return `<section class="rq${on ? " on" : ""}${open ? " open" : ""}${pop.focus === id ? " focus" : ""}" data-rqid="${id}">
      <div class="rq-h" data-acc="${id}"><span class="num">${r.n}</span><span class="tt">${esc(r.t)}${r.d ? `<i>${esc(r.d)}</i>` : ""}</span>
      ${r.opt ? `<label class="sw" onclick="event.stopPropagation()"><input type="checkbox" data-sw="${id}"${on ? " checked" : ""} aria-label="${esc(r.t)}"><i></i></label>` : ""}
      ${(!r.opt || on) ? `<span class="chev">${I.chev}</span>` : ""}</div>
      <div class="rq-b">${body}</div></section>`;
  }
  function fmtHTML() {
    return `${SEL("Гарнитура", "font", M.FONTS)}
      <div class="g2">${SEL("Кегль", "pt", [[12, "12"], [13, "13"], [14, "14"]], { num: true })}${SEL("Интервал", "spacing", [[1, "1"], [1.5, "1,5"]], { num: true })}</div>
      ${SEG("Бланк", "layout", [["corner", "Угловой"], ["long", "Продольный"]])}
      ${SEG("Реквизиты", "reqAlign", [["flag", "Флагом"], ["center", "По центру"]])}
      ${TG("Хранение свыше 10 лет", "longStorage", "левое поле 30 мм, иначе 20 мм (6.1)")}
      ${TG("Нумерация со 2-го листа", "numbering", "по центру верхнего поля (3.2)")}
      ${TG("Заголовки разделов по центру", "headingCenter")}
      ${TG("Заголовок к тексту по центру", "titleCenter", "продольные бланки органов власти")}
      ${TG("Полужирное наименование организации", "boldOrg")}
      ${TG("Полужирный вид документа", "boldDocType")}
      ${TG("Полужирный заголовок к тексту", "boldTitle")}
      ${TG("Титульный лист", "titlePage", "приложение А")}
      ${TG("Направляющие и зоны на листе", "guides", "номера реквизитов, границы полей")}
      <p class="note">Гарнитуру и кегль устанавливает организация; рекомендованы 12, 13, 14 (3.3). Для точного совпадения со Word используйте шрифты, установленные в системе.</p>`;
  }
  function addHTML() {
    return GROUPS.map(([g, ids]) => {
      const rows = ids.filter(id => rqVisible(id) && (REQS[id].opt || id === "addressee")).map(id => {
        const r = REQS[id], on = id === "addressee" ? st.addressees.length > 0 : r.on(st);
        return `<button class="menu-i${on ? " done" : ""}" data-addrq="${id}"><span class="num">${r.n}</span><span class="tt">${esc(r.t)}${r.d ? `<i>${esc(r.d)}</i>` : ""}</span>${on ? "✓" : ""}</button>`;
      }).join("");
      return rows ? `<div class="menu-g">${g}</div>${rows}` : "";
    }).join("");
  }
  function chkHTML() {
    const list = M.validate(st);
    return list.map((v, i) => `<button class="chk ${v.level}" data-chk="${i}"><i class="dot"></i><code>${v.clause}</code><span>${esc(v.text)}</span></button>`).join("") ||
      `<div class="chk ok"><i class="dot"></i><code>OK</code><span>Замечаний нет.</span></div>`;
  }
  function textHTML() {
    return `<textarea class="txt" id="txt" spellcheck="true" placeholder="Вставьте или напишите текст документа.&#10;Каждая строка — абзац.">${esc(M.blocksToText(st.blocks))}</textarea>
      <div class="txt-help"><span><code># </code>заголовок</span><span><code>1. </code>пункт</span><span><code>- </code>список</span><span><code>ПРИКАЗЫВАЮ:</code>распорядительное слово</span></div>`;
  }

  function rebuildPop() {
    if (!pop.open) return;
    const p = popEl(); let h = "", b = "", f = "";
    if (pop.kind === "zone") {
      const z = ZONES[pop.key]; h = z.t; b = z.r.map(rqHTML).join("");
    } else if (pop.kind === "fmt") { h = "Оформление"; b = fmtHTML(); f = "ГОСТ Р 7.0.97-2025 · разделы 3 и 6"; }
    else if (pop.kind === "add") { h = "Добавить реквизит"; b = addHTML(); }
    else if (pop.kind === "chk") { h = "Проверка по ГОСТ"; b = `<div>${chkHTML()}</div>`; }
    else if (pop.kind === "text") { h = "Текст документа"; b = textHTML(); }
    const keep = pop.kind === "text" ? ($("#txt")?.value) : null;
    const scroll = $(".pop-b", p)?.scrollTop || 0;
    p.innerHTML = `<div class="pop-h"><h3>${h}</h3>${pop.kind === "text" ? `<button class="btn sm" data-act="recognize" title="Найти в тексте реквизиты и разложить по местам">Распознать реквизиты</button>` : ""}<button class="mini" data-close aria-label="Закрыть">${I.x}</button></div><div class="pop-b">${b}</div>${f ? `<div class="pop-f">${f}</div>` : ""}`;
    if (keep != null && $("#txt")) $("#txt").value = keep;
    const nb = $(".pop-b", p); if (nb) nb.scrollTop = scroll;
  }

  /* ——— изменения ——— */
  function changed(structural) {
    bindCurrent(); render(false); renderDocs(); persist(); snapSoon();
    if (structural) { rebuildPop(); placePop(); }
    clearTimeout(popPlaceT); popPlaceT = setTimeout(placePop, 140);
  }
  let popPlaceT = 0;
  function pickImage(cb) {
    const inp = $("#fileImg"); inp.value = "";
    inp.onchange = () => {
      const f = inp.files?.[0]; if (!f) return cb(null);
      const fr = new FileReader();
      fr.onload = () => { const img = new Image(); img.onload = () => cb(fr.result, img.naturalWidth / img.naturalHeight); img.onerror = () => toast("Не удалось прочитать изображение", "err"); img.src = fr.result; };
      fr.readAsDataURL(f);
    };
    inp.click();
  }
  const LISTS = { addressees: () => st.addressees, att: () => st.attachments.items, signers: () => st.signers, visas: () => st.visas };
  const NEW = {
    addressees: () => ({ id: uid(), lines: "", address: "" }),
    att: () => ({ id: uid(), title: "", pages: "", copies: "", firstOnly: false, bound: false }),
    signers: () => ({ id: uid(), position: "", name: "", includeOrg: false, equal: false }),
    visas: () => ({ id: uid(), position: "", name: "", date: "", remarks: false })
  };

  function onPopInput(e) {
    const t = e.target;
    if (t.id === "txt") { st.blocks = M.blocksFromLines(t.value); changed(false); return; }
    if (t.dataset.b) {
      let v = t.type === "checkbox" ? t.checked : t.value;
      if (t.dataset.t === "num") v = parseFloat(v);
      if (t.dataset.b === "kind") { setKind(st, v); return changed(true); }
      setPath(st, t.dataset.b, v);
      if (t.dataset.b === "emblem.wMm" && st.emblem) st.emblem.hMm = st.emblem.wMm / st.emblem.ratio;
      if (t.dataset.b === "qr.wMm" && st.qr) st.qr.hMm = st.qr.wMm / st.qr.ratio;
      if (t.type === "range") { const o = t.parentElement.querySelector("b"); if (o) o.textContent = `${v} мм`; }
      return changed(e.type === "change" && (t.type === "checkbox" || t.tagName === "SELECT"));
    }
    if (t.dataset.list) {
      const it = LISTS[t.dataset.list]().find(x => x.id === t.dataset.id); if (!it) return;
      it[t.dataset.k] = t.type === "checkbox" ? t.checked : t.value;
      return changed(e.type === "change" && t.type === "checkbox");
    }
  }
  function enableRq(id, on) {
    const r = REQS[id];
    if (on) {
      if (id === "emblem") { pickImage((src, ratio) => { if (!src) return rebuildPop(); st.emblem = { dataUrl: src, ratio, wMm: 20, hMm: 20 / ratio, type: "emblem", place: "center" }; pop.openSet.add(id); changed(true); }); return; }
      if (id === "qr") { pickImage((src, ratio) => { if (!src) return rebuildPop(); st.qr = { dataUrl: src, ratio, wMm: 20, hMm: 20 / ratio }; pop.openSet.add(id); changed(true); }); return; }
      r.set(st, true); pop.openSet.add(id);
      if (id === "signers" && !st.signers.length) st.signers.push(NEW.signers());
    } else { r.set(st, false); pop.openSet.delete(id); }
    changed(true);
  }
  function onPopClick(e) {
    const t = e.target;
    if (t.closest("[data-close]")) return closePop();
    const seg = t.closest("[data-seg] button");
    if (seg) { const p = seg.parentElement.dataset.seg; setPath(st, p, seg.dataset.v);
      if (p === "approval.kind" || p === "agreement.kind") {   // 5.16, 5.20: «УТВЕРЖДАЮ» — только за должностным лицом
        const k = p.split(".")[0], person = seg.dataset.v === "person";
        st[k].word = k === "approval" ? (person ? "УТВЕРЖДАЮ" : "УТВЕРЖДЕНО") : "СОГЛАСОВАНО";
      }
      if (p === "emblem.type" && st.emblem && st.emblem.type !== "tm" && st.emblem.place === "left") st.emblem.place = "center";
      return changed(true); }
    const acc = t.closest("[data-acc]");
    if (acc) { const id = acc.dataset.acc, r = REQS[id];
      if (r.opt && !r.on(st)) return;
      const key = r.opt ? id : "!" + id;
      if (pop.openSet.has(key)) pop.openSet.delete(key); else pop.openSet.add(key);
      pop.focus = id; rebuildPop(); return; }
    const addrq = t.closest("[data-addrq]");
    if (addrq) { const id = addrq.dataset.addrq, r = REQS[id];
      if (id === "addressee") { if (!st.addressees.length) { st.addressees.push(NEW.addressees()); changed(false); } openPop("zone", r.zone, $(`.pg [data-zone="${r.zone}"]`), id); return; }
      if (!r.on(st)) { enableRq(id, true); }
      pop.focus = id; pop.openSet.add(id);
      const z = r.zone; if (r.on(st)) { openPop("zone", z, $(`.pg [data-zone="${z}"]`), id); } return; }
    const ad = t.closest("[data-add]");
    if (ad) { const k = ad.dataset.add;
      if (k === "addressees" && st.addressees.length >= 4) return toast("Не более четырёх адресатов (5.15)", "err");
      LISTS[k]().push(NEW[k]()); return changed(true); }
    const dl = t.closest("[data-del-item]");
    if (dl) { const [k, id] = dl.dataset.delItem.split(":"); const a = LISTS[k](), i = a.findIndex(x => x.id === id); if (i >= 0) a.splice(i, 1); return changed(true); }
    const mv = t.closest("[data-move]");
    if (mv) { const [k, id, d] = mv.dataset.move.split(":"), a = LISTS[k](), i = a.findIndex(x => x.id === id), j = i + +d; if (i >= 0 && j >= 0 && j < a.length) { [a[i], a[j]] = [a[j], a[i]]; changed(true); } return; }
    const c = t.closest("[data-chk]");
    if (c) { const v = M.validate(st)[+c.dataset.chk]; if (v?.zone && ZONES[v.zone]) openPop("zone", v.zone, $(`.pg [data-zone="${v.zone}"]`), v.rq || ""); else if (v?.zone === "format") openPop("fmt", "", null); return; }
    const od = t.closest("[data-org-del]"); if (od) { e.stopPropagation(); dict.orgs.splice(+od.dataset.orgDel, 1); saveDict(); return rebuildPop(); }
    const org = t.closest("[data-org]"); if (org) { const o = dict.orgs[+org.dataset.org]; st.org = Object.assign({}, st.org, M.clone(o.data)); st.use.orgName = true; toast(`Подставлено: ${o.label}`); return changed(true); }
    const sd = t.closest("[data-signer-del]"); if (sd) { e.stopPropagation(); dict.signers.splice(+sd.dataset.signerDel, 1); saveDict(); return rebuildPop(); }
    const sg = t.closest("[data-signer]"); if (sg) { const o = dict.signers[+sg.dataset.signer]; st.signers = [{ id: uid(), ...M.clone(o.data) }]; return changed(true); }
    const act = t.closest("[data-act]")?.dataset.act;
    if (act === "emblem") pickImage((src, ratio) => { if (src) { Object.assign(st.emblem, { dataUrl: src, ratio, hMm: st.emblem.wMm / ratio }); changed(true); } });
    else if (act === "qr") pickImage((src, ratio) => { if (src) { Object.assign(st.qr, { dataUrl: src, ratio, hMm: st.qr.wMm / ratio }); changed(true); } });
    else if (act === "text") openText();
    else if (act === "recognize") {
      const v = $("#txt")?.value || ""; if (!v.trim()) return toast("Сначала вставьте текст", "err");
      closePop(); applyText(v, { forceReplace: true });
    } else if (act === "saveOrg") {
      const label = st.org.short || (st.org.name || "").split("\n")[0]; if (!label) return toast("Заполните наименование организации", "err");
      dict.orgs = dict.orgs.filter(o => o.label !== label); dict.orgs.unshift({ label, data: M.clone(st.org) }); saveDict(); rebuildPop(); toast("Организация запомнена");
    } else if (act === "saveSigner") {
      const s = st.signers[st.signers.length - 1]; if (!s || !s.name) return toast("Заполните подписанта", "err");
      const label = `${M.normalizeName(s.name)}${s.position ? ` · ${s.position.split("\n")[0]}` : ""}`;
      dict.signers = dict.signers.filter(o => o.label !== label); dict.signers.unshift({ label, data: { position: s.position, name: M.normalizeName(s.name), includeOrg: s.includeOrg, equal: false } }); saveDict(); rebuildPop(); toast("Подписант запомнен");
    }
  }
  function openText(focus) {
    openPop("text", "", null);
    const t = $("#txt"); if (t) { t.focus(); if (!focus) t.setSelectionRange(t.value.length, t.value.length); }
  }

  /* вставка в текстовый редактор */
  document.addEventListener("paste", e => {
    const t = e.target; if (!t || t.id !== "txt") return;
    const text = e.clipboardData?.getData("text/plain") || ""; if (!text.trim()) return;
    e.preventDefault();
    const whole = !t.value.trim() || (t.selectionStart === 0 && t.selectionEnd === t.value.length);
    if (whole) { closePop(); applyText(text, { forceReplace: true }); return; }
    const norm = M.blocksToText(M.blocksFromText(text));
    const a = t.selectionStart, b = t.selectionEnd;
    t.value = t.value.slice(0, a) + norm + t.value.slice(b);
    t.setSelectionRange(a + norm.length, a + norm.length);
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }, true);

  /* ——— события интерфейса ——— */
  function init() {
    load();
    const cur = db.docs.find(d => d.id === db.current); st = cur.state; snap();
    const sel = $("#kind"); sel.innerHTML = M.KINDS.map(k => `<option value="${k[0]}">${k[1]}</option>`).join("");
    applyTheme(); if (!db.side || innerWidth <= 900) $("#app").classList.add("no-side");
    renderDocs(); render(true);

    const p = popEl();
    p.addEventListener("input", onPopInput); p.addEventListener("change", onPopInput);
    p.addEventListener("click", e => { e.__inPop = true; onPopClick(e); });   // метка нужна: после перерисовки целевой узел отсоединён от #pop
    p.addEventListener("change", e => { const sw = e.target.dataset.sw; if (sw) enableRq(sw, e.target.checked); });

    stage().addEventListener("click", e => {
      const btn = e.target.closest("[data-act]");
      if (btn) { e.stopPropagation(); const a = btn.dataset.act; if (a === "paste") pasteFromClipboard(); else if (a === "write") openText(); else if (a === "example") { const kind = st.kind === "letter" || st.kind === "order" || st.kind === "statement" ? st.kind : "letter"; st = M.exampleState(kind); bindCurrent(); snap(); render(true); renderDocs(); persist(); toast("Это пример — нажмите на любое поле, чтобы изменить", "", { label: "Очистить", run: () => { st = M.defaultState(kind); bindCurrent(); snap(); render(true); renderDocs(); persist(); } }); } return; }
      const z = e.target.closest("[data-zone]");
      if (!z) { closePop(); return; }
      const zone = z.dataset.zone, rq = z.dataset.rq;
      if (zone === "body" && rq === "text") { openText(); return; }
      if (rq === "more") { openPop("add", "", z); return; }
      openPop("zone", zone, z, rq);
    });
    stage().addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-zone]")) { e.preventDefault(); e.target.click(); } });

    $("#docs").addEventListener("click", e => {
      const x = e.target.closest("[data-del]"); if (x) { e.stopPropagation(); return deleteDoc(x.dataset.del); }
      const d = e.target.closest("[data-doc]"); if (d) openDoc(d.dataset.doc);
    });
    $("#q").addEventListener("input", renderDocs);
    $("#newDoc").onclick = () => newDoc(st.kind);
    $("#btnSide").onclick = () => { const a = $("#app"); if (innerWidth <= 900) a.classList.toggle("side-open"); else { a.classList.toggle("no-side"); db.side = !a.classList.contains("no-side"); persist(); setTimeout(() => { applyZoom(); placePop(); }, 280); } };
    $("#kind").onchange = e => { setKind(st, e.target.value); bindCurrent(); snap(); render(true); renderDocs(); persist(); rebuildPop(); };
    $("#zIn").onclick = () => setZoom(zoomVal + 0.1); $("#zOut").onclick = () => setZoom(zoomVal - 0.1);
    $("#zFit").onclick = () => { zoomMode = "fit"; applyZoom(); };
    const toggle = (kind, btn) => () => { if (pop.open && pop.kind === kind) closePop(); else openPop(kind, "", $(btn)); };
    $("#btnAdd").onclick = toggle("add", "#btnAdd"); $("#btnFmt").onclick = toggle("fmt", "#btnFmt"); $("#btnChk").onclick = toggle("chk", "#btnChk");
    $("#btnDocx").onclick = exportDocx; $("#btnPrint").onclick = doPrint;
    $("#btnTheme").onclick = () => { const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light"); db.theme = cur === "dark" ? "light" : "dark"; applyTheme(); persist(); };
    $("#btnHelp").onclick = showHelp;
    $("#btnExport").onclick = exportJson;
    $("#btnImport").onclick = () => { const i = $("#fileJson"); i.value = ""; i.onchange = () => importJson(i.files?.[0]); i.click(); };

    document.addEventListener("keydown", e => {
      const mod = e.ctrlKey || e.metaKey, code = e.code;
      if (e.key === "Escape") { if (pop.open) { closePop(); } return; }
      if (mod && code === "KeyP") { e.preventDefault(); doPrint(); }
      else if (mod && code === "KeyE") { e.preventDefault(); exportDocx(); }
      else if (mod && code === "KeyS") { e.preventDefault(); persist(true); toast("Сохранено на этом устройстве"); }
      else if (mod && e.altKey && code === "KeyN") { e.preventDefault(); newDoc(st.kind); }
      else if (mod && code === "KeyZ" && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    });
    document.addEventListener("click", e => {
      if (!pop.open || popEl().hidden) return;
      if (e.__inPop || e.target.closest("#pop, .pg, .bar, #toast, .side")) return;
      closePop();
    });

    /* перетаскивание текстового файла на лист */
    let dragN = 0;
    const dropEl = () => $(".drop") || (() => { const d = document.createElement("div"); d.className = "drop"; d.textContent = "Отпустите файл .txt, .md или .json"; document.body.appendChild(d); return d; })();
    addEventListener("dragenter", e => { if (e.dataTransfer?.types?.includes("Files")) { dragN++; dropEl(); } });
    addEventListener("dragleave", () => { if (--dragN <= 0) { dragN = 0; $(".drop")?.remove(); } });
    addEventListener("dragover", e => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); });
    addEventListener("drop", e => {
      dragN = 0; $(".drop")?.remove();
      const f = e.dataTransfer?.files?.[0]; if (!f) return; e.preventDefault();
      if (/\.json$/i.test(f.name)) importJson(f); else f.text().then(t => applyText(t)).catch(() => toast("Не удалось прочитать файл", "err"));
    });
    addEventListener("beforeunload", () => persist(true));
    if (window.ResizeObserver) new ResizeObserver(() => { if (zoomMode === "fit") applyZoom(); }).observe(stage());
    document.fonts?.ready?.then(() => render(true));

    /* ——— кастомные тултипы ——— */
    const tipEl = document.createElement("div");
    tipEl.className = "tooltip";
    document.body.appendChild(tipEl);
    let tipTarget = null, tipTimer = 0;
    function showTip(el) {
      const text = el.dataset.tooltip; if (!text) return;
      tipTarget = el; tipEl.textContent = text; tipEl.classList.add("show");
      const r = el.getBoundingClientRect(), tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
      let x = r.left + r.width / 2 - tw / 2;
      let y = r.top - th - 10;
      if (x < 8) x = 8; if (x + tw > innerWidth - 8) x = innerWidth - tw - 8;
      if (y < 8) y = r.bottom + 10;
      tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
    }
    function hideTip() { tipEl.classList.remove("show"); tipTarget = null; }
    document.addEventListener("mouseover", e => {
      const el = e.target.closest("[data-tooltip]");
      if (el) { clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(el), 300); }
    });
    document.addEventListener("mouseout", e => {
      const el = e.target.closest("[data-tooltip]");
      if (el === tipTarget) { clearTimeout(tipTimer); hideTip(); }
    });
    document.addEventListener("click", () => hideTip());
    window.addEventListener("scroll", hideTip, { passive: true });
    window.addEventListener("resize", hideTip);
  }

  function updateChk() {
    const list = M.validate(st), e = list.filter(x => x.level === "err").length, w = list.filter(x => x.level === "warn").length, n = e + w;
    const b = $("#chkBadge"); b.textContent = n ? String(n) : "✓"; b.className = `badge ${e ? "err" : n ? "" : "ok"}`;
    if (pop.open && pop.kind === "chk") rebuildPop();
  }
  function applyTheme() { const t = db.theme; if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }

  /* ——— выгрузка ——— */
  function download(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 15000);
  }
  async function exportDocx() {
    const btn = $("#btnDocx"); btn.disabled = true;
    try {
      const Lp = LY.buildLayout(st);
      const blob = await DX.exportDocx(Lp, st);
      download(blob, `${M.fileTitle(st)}.docx`);
      const errs = M.validate(st).filter(v => v.level === "err").length;
      toast(errs ? `Файл сохранён. Есть замечаний по ГОСТ: ${errs}` : "Файл .docx сохранён", errs ? "" : "");
    } catch (err) { console.error(err); toast(`Ошибка выгрузки: ${err.message}`, "err"); }
    btn.disabled = false;
  }
  function doPrint() {
    const host = $("#printHost"), Lp = LY.buildLayout(st);
    PV.renderPages(host, Lp, st, {});
    const t = document.title; document.title = M.fileTitle(st);
    requestAnimationFrame(() => requestAnimationFrame(() => { window.print(); setTimeout(() => { document.title = t; }, 600); }));
  }
  function exportJson() {
    download(new Blob([JSON.stringify({ app: "gostructor", std: M.STD, state: st }, null, 2)], { type: "application/json" }), `${M.fileTitle(st)}.gostr.json`);
  }
  function importJson(f) {
    if (!f) return;
    f.text().then(t => { const j = JSON.parse(t); newDoc("letter", M.migrate(j.state || j)); toast("Набор загружен"); }).catch(() => toast("Некорректный файл .json", "err"));
  }
  function showHelp() {
    const p = popEl(); pop.open = true; pop.kind = "help"; p.hidden = false;
    p.innerHTML = `<div class="pop-h"><h3>ГОСТРУКТОР</h3><button class="mini" data-close>${I.x}</button></div><div class="pop-b" style="padding:12px 16px 16px;font-size:13px;line-height:1.55">
      <p style="margin-top:0"><b>Как пользоваться.</b> Вставьте текст (Ctrl+V) — реквизиты распознаются и встают на свои места. Любое поле листа можно нажать: откроется список реквизитов этой зоны по ГОСТ Р 7.0.97-2025.</p>
      <p>Пустые пунктирные поля — места реквизитов, которые ещё не заполнены. Они не попадут ни в Word, ни в PDF.</p>
      <p><b>Горячие клавиши.</b> Ctrl+V — вставить текст · Ctrl+E — Word · Ctrl+P — PDF · Ctrl+Z — отмена · Esc — закрыть панель.</p>
      <p class="note">Всё работает в браузере. Документы хранятся только на этом устройстве (localStorage); ничего не отправляется на сервер. Стандарт — ГОСТ Р 7.0.97-2025; программа помогает с оформлением, но не заменяет внутренние правила вашей организации (ЛНА).</p>
      <p class="note" style="margin-top:16px;color:var(--mute);font-size:12px">Бесплатно. Безопасно. Безупречно. Сказать спасибо @vnvax</p></div>`;
    p.classList.remove("drawer"); p.style.left = "auto"; p.style.right = "16px"; p.style.top = "58px"; p.style.bottom = "auto";
  }

  init();
  window.GS.app = { get state() { return st; }, applyText, render, openPop };
})();
