/* ГОСТРУКТОР · model.js
   Состояние документа, справочники, проверки по ГОСТ Р 7.0.97-2025.
   Логика реквизитов перенесена из конструктора приложения «T» и расширена:
   флаги `use` (какие реквизиты добавлены в документ), блок «cmd», миграция старых наборов. */
(function () {
  const G = typeof window !== "undefined" ? (window.GS = window.GS || {}) : null;

  const STD = "ГОСТ Р 7.0.97-2025";
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const KINDS = [
    ["letter", "Деловое письмо"], ["order", "Приказ"], ["instruction", "Распоряжение"], ["act", "Акт"],
    ["protocol", "Протокол"], ["contract", "Договор"], ["regulation", "Положение / инструкция"],
    ["statement", "Заявление"], ["complaint", "Жалоба"], ["report", "Сообщение о преступлении"],
    ["other", "Другой документ"]
  ];
  const KIND_SHORT = { letter: "Письмо", order: "Приказ", instruction: "Распоряжение", act: "Акт", protocol: "Протокол",
    contract: "Договор", regulation: "Положение", statement: "Заявление", complaint: "Жалоба", report: "Сообщение", other: "Документ" };
  const DOC_TYPE_BY_KIND = { order: "ПРИКАЗ", instruction: "РАСПОРЯЖЕНИЕ", act: "АКТ", protocol: "ПРОТОКОЛ",
    contract: "ДОГОВОР", regulation: "ПОЛОЖЕНИЕ", statement: "ЗАЯВЛЕНИЕ", complaint: "ЖАЛОБА",
    report: "СООБЩЕНИЕ О ПРЕСТУПЛЕНИИ" };
  const FONTS = [
    ["Times New Roman", "Times New Roman"], ["Arial", "Arial"], ["Calibri", "Calibri"],
    ["PT Astra Serif", "PT Astra Serif"], ["PT Serif", "PT Serif"], ["PT Sans", "PT Sans"]
  ];
  /* CSS-стеки для экрана: метрически совместимые замены, чтобы лист на экране совпадал с Word */
  const FONT_STACK = {
    "Times New Roman": '"Times New Roman","Doc Serif","Liberation Serif",Tinos,serif',
    "Arial": 'Arial,"Liberation Sans",Arimo,Helvetica,sans-serif',
    "Calibri": 'Calibri,Carlito,"Liberation Sans",sans-serif',
    "PT Astra Serif": '"PT Astra Serif","PT Serif","Doc Serif","Times New Roman",serif',
    "PT Serif": '"PT Serif","PT Astra Serif","Doc Serif","Times New Roman",serif',
    "PT Sans": '"PT Sans","PT Astra Sans",Arial,"Liberation Sans",sans-serif'
  };

  const mmTwip = mm => Math.ceil(mm * 1440 / 25.4);
  const mmPx = mm => mm * 96 / 25.4;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function formatDate(iso, style = "words") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return iso || "";
    const [, y, mo, d] = m;
    return style === "digits" ? `${d}.${mo}.${y}` : `${d} ${MONTHS[+mo - 1]} ${y} г.`;
  }
  function isoFromAny(s) {
    const t = String(s || "").trim();
    let m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t);
    if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    m = /^(\d{1,2})\s+([а-яё]+)\s+(\d{4})/i.exec(t);
    if (m) { const i = MONTHS.indexOf(m[2].toLowerCase()); if (i >= 0) return `${m[3]}-${String(i + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : "";
  }

  /* «Петров Пётр Петрович» / «Петров П.П.» / «П. П. Петров» → «П.П. Петров» (5.22) */
  function normalizeName(s) {
    let t = String(s || "").trim().replace(/\s+/g, " ");
    if (!t) return "";
    let m = /^([А-ЯЁA-Z])\.\s*([А-ЯЁA-Z])\.\s*(.+)$/.exec(t);
    if (m) return `${m[1]}.${m[2]}. ${m[3]}`;
    m = /^([А-ЯЁ][а-яё-]+)\s+([А-ЯЁ])[а-яё]+\s+([А-ЯЁ])[а-яё]+$/.exec(t);
    if (m) return `${m[2]}.${m[3]}. ${m[1]}`;
    m = /^([А-ЯЁ][а-яё-]+)\s+([А-ЯЁ])\.\s*([А-ЯЁ])\.$/.exec(t);
    if (m) return `${m[2]}.${m[3]}. ${m[1]}`;
    return t;
  }
  function normalizeEtiquette(s) {
    let t = String(s || "").trim().replace(/[.;!]+$/, "");
    if (!t) return "";
    t = t[0].toUpperCase() + t.slice(1);
    return t.endsWith(",") ? t : t + ",";
  }

  const isLetter = st => st.kind === "letter";
  const isPersonalDoc = st => st.kind === "statement" || st.kind === "complaint" || st.kind === "report";
  const noDocType = st => isLetter(st);
  const NOTE_RE = /записк|докладн/i;
  const noPlace = st => isLetter(st) || (st.kind === "other" && NOTE_RE.test((st.docType || "").trim()));
  const docTypeText = st => noDocType(st) ? "" :
    (st.kind === "other" ? (st.docType || "") : (DOC_TYPE_BY_KIND[st.kind] || st.docType || "")).toUpperCase();
  const ATT_FORBIDDEN_KINDS = ["order", "instruction", "contract", "regulation"];
  const ATT_FORBIDDEN_RE = /приказ|распоряжен|постановлен|решени|положен|инструкц|правил|договор|план|отчет|отчёт/i;
  const noAttMark = st => ATT_FORBIDDEN_KINDS.includes(st.kind) ||
    (st.kind === "other" && ATT_FORBIDDEN_RE.test((st.docType || "").trim()));
  const ATT_REF_BY_TYPE = { "ПРИКАЗ": "приказу", "РАСПОРЯЖЕНИЕ": "распоряжению", "АКТ": "акту",
    "ПРОТОКОЛ": "протоколу", "ДОГОВОР": "договору", "ПОЛОЖЕНИЕ": "положению", "ЗАЯВЛЕНИЕ": "заявлению",
    "ЖАЛОБА": "жалобе", "СООБЩЕНИЕ О ПРЕСТУПЛЕНИИ": "сообщению о преступлении" };

  /* Какие необязательные реквизиты по умолчанию лежат в документе заданного вида */
  function defaultUse(kind) {
    const personal = kind === "statement" || kind === "complaint" || kind === "report";
    return {
      formCode: false, orgName: false, orgUnit: false, orgPosition: false, orgInfo: false,
      access: false, reply: false, place: kind !== "letter" && !personal, title: !personal,
      salutation: false, etiquette: false, sender: personal
    };
  }

  function defaultState(kind = "letter") {
    const personal = kind === "statement" || kind === "complaint" || kind === "report";
    return {
      v: 2, kind, docType: "", layout: kind === "letter" ? "corner" : "long", reqAlign: "flag",
      font: "Times New Roman", pt: 14, spacing: 1.5, longStorage: true,
      dateStyle: "words", numbering: true, titlePage: false,
      boldOrg: true, boldDocType: true, boldTitle: false, titleCenter: false, headingCenter: true,
      use: defaultUse(kind),
      emblem: null, formCode: "", control: false,
      org: { parent: "", name: "", short: "", unit: "", position: "", info: "" },
      access: { text: "", copy: "" },
      date: todayISO(), number: "", replyNumber: "", replyDate: "", place: "",
      approval: { on: false, kind: "person", word: "УТВЕРЖДАЮ", position: "", name: "", date: "", docKind: "", org: "", docDate: "", docNumber: "", board: "", protDate: "", protNumber: "" },
      agreement: { on: false, place: "bottom", kind: "person", word: "СОГЛАСОВАНО", position: "", name: "", date: "", docKind: "", org: "", docDate: "", docNumber: "", board: "", protDate: "", protNumber: "" },
      addressees: [], title: "", salutation: "", etiquette: "", sender: "",
      blocks: [],
      attachments: { on: false, namedInText: false, sheets: false, items: [] },
      signers: [], ep: { on: false, kind: "uq", cert: "", owner: "", from: "", to: "", signedAt: "", custom: "" },
      seal: false,
      executor: { on: false, fio: "", unit: "", position: "", phone: "", email: "", asFooter: false },
      visas: [], copyCert: { on: false, position: "", name: "", date: "", storage: "", fileNo: "", year: "" },
      toFile: { on: false, no: "", year: "", position: "", date: "" },
      qr: null, guides: false
    };
  }

  /* Приводит набор (в том числе из старого конструктора, v1) к текущей схеме */
  function migrate(raw) {
    const base = defaultState((raw && raw.kind) || "letter");
    const s = Object.assign(base, clone(raw || {}));
    ["org", "access", "approval", "agreement", "attachments", "ep", "executor", "copyCert", "toFile"].forEach(k => {
      s[k] = Object.assign({}, base[k], (raw && raw[k]) || {});
    });
    if (!raw || !raw.use) {
      const u = defaultUse(s.kind);
      if (raw) {
        u.formCode = !!s.formCode; u.orgName = !!(s.org.name || s.org.short || s.org.parent);
        u.orgUnit = !!s.org.unit; u.orgPosition = !!s.org.position; u.orgInfo = !!s.org.info;
        u.access = !!s.access.text; u.reply = !!(s.replyNumber || s.replyDate); u.place = !!s.place || u.place;
        u.title = !!s.title || u.title; u.salutation = !!s.salutation; u.etiquette = !!s.etiquette; u.sender = !!s.sender || u.sender;
      }
      s.use = u;
    } else s.use = Object.assign(defaultUse(s.kind), raw.use);
    s.v = 2;
    s.blocks = (s.blocks || []).map(b => ({ id: b.id || uid(), type: b.type || "p", text: b.text || "", runs: b.runs || null, bold: !!b.bold, n: b.n }));
    ["addressees", "signers", "visas"].forEach(k => { s[k] = (s[k] || []).map(x => ({ id: x.id || uid(), ...x })); });
    s.attachments.items = (s.attachments.items || []).map(x => ({ id: x.id || uid(), ...x }));
    if (!FONTS.some(f => f[0] === s.font)) s.font = "Times New Roman";
    return s;
  }

  /* Заготовки: пример и заготовки по видам документов */
  function exampleState(kind = "letter") {
    const s = defaultState(kind);
    const b = (type, text, bold = false) => ({ id: uid(), type, text, runs: null, bold });
    s.org = { parent: "", name: 'Общество с ограниченной ответственностью\n«Ромашка»', short: "ООО «Ромашка»", unit: "", position: "",
      info: "125167, г. Москва, ул. Образцова, д. 12, стр. 1\nтел. +7 (495) 000-00-00, e-mail: info@romashka.example\nОКПО 00000000; ОГРН 1000000000000; ИНН/КПП 7700000000/770001001" };
    Object.assign(s.use, { orgName: true, orgInfo: true });
    s.number = "04-17/128";
    if (kind === "letter") {
      s.addressees = [{ id: uid(), lines: "Директору ООО «Северный проектный институт»\nСмирнову А.В.", address: "" }];
      s.title = "О предоставлении копии акта проверки";
      s.salutation = "Уважаемый Алексей Владимирович!"; s.etiquette = "С уважением,";
      Object.assign(s.use, { salutation: true, etiquette: true, title: true });
      s.blocks = [
        b("p", "Просим направить в адрес ООО «Ромашка» копию акта проверки проектной документации по объекту «Речной вокзал», заверенную в установленном порядке."),
        b("p", "Копия необходима для подготовки сводного заключения по разделу «Конструктивные решения» в срок до 01.12.2026.")
      ];
      s.attachments = { on: true, namedInText: false, sheets: false, items: [{ id: uid(), title: "Перечень запрашиваемых документов", pages: "2", copies: "1", firstOnly: false, bound: false }] };
      s.signers = [{ id: uid(), position: "Генеральный директор", name: "И.И. Иванов", includeOrg: false, equal: false }];
      s.executor = { on: true, fio: "Иван Иванович Иванов", unit: "управление делопроизводства", position: "специалист", phone: "+7 (495) 000-00-00", email: "info@romashka.example", asFooter: false };
    } else if (kind === "order") {
      s.number = "128-к"; s.use.place = true; s.place = "Москва"; s.title = "О создании аттестационной комиссии";
      s.blocks = [
        b("p", "В целях проведения аттестации работников проектного отдела"),
        b("cmd", "ПРИКАЗЫВАЮ:", true),
        b("num", "Создать аттестационную комиссию в составе: председатель — заместитель генерального директора Сидоров С.С.; члены комиссии — начальник проектного отдела Кузнецов К.К., специалист службы кадров Сидорова А.И."),
        b("num", "Комиссии представить результаты аттестации в срок до 25.12.2026."),
        b("num", "Контроль за исполнением приказа оставляю за собой.")];
      s.signers = [{ id: uid(), position: "Генеральный директор", name: "И.И. Иванов", includeOrg: false, equal: false }];
      s.visas = [{ id: uid(), position: "Начальник юридического отдела", name: "А.А. Кузнецов", date: "", remarks: false }];
    } else if (kind === "statement") {
      s.org = defaultState().org; s.use = defaultUse(kind); s.number = "";
      s.addressees = [{ id: uid(), lines: "Генеральному директору\nООО «Ромашка»\nИ.И. Иванову", address: "" }];
      s.sender = "от Сидоровой Анны Ивановны,\nведущего специалиста проектного отдела";
      s.blocks = [b("p", "Прошу предоставить мне часть ежегодного оплачиваемого отпуска продолжительностью 5 календарных дней с 07.12.2026 по 11.12.2026.")];
      s.signers = [{ id: uid(), position: "", name: "А.И. Сидорова", includeOrg: false, equal: false }];
    }
    return s;
  }

  let mctx = null;
  function measureMm(text, font, pt, bold) {
    try {
      mctx = mctx || document.createElement("canvas").getContext("2d");
      mctx.font = `${bold ? "700 " : ""}${pt}pt ${FONT_STACK[font] || font}`;
      return mctx.measureText(text).width * 25.4 / 96;
    } catch { return 0; }
  }

  /* Проверки по стандарту. focus — идентификатор требуемого реквизита (rq) или зоны */
  function validate(st) {
    const out = [];
    const add = (level, clause, text, zone, rq) => out.push({ level, clause, text, zone, rq });
    const zone = st.layout === "corner" ? 80 : 120;
    const personal = isPersonalDoc(st);
    if (!st.title.trim() && !personal) add("warn", "5.17", "Заголовок к тексту («О …») входит в состав общего бланка и бланка письма (6.7) — для документа на бланке его обычно оформляют.", "title", "title");
    else if (st.title && !/^(О|Об|Обо)\s/i.test(st.title.trim()) && !personal) add("info", "5.17", "Заголовок обычно формулируется с предлогом «О» («Об»).", "title", "title");
    if (!noDocType(st) && !docTypeText(st)) add("err", "5.9", "Не указано наименование вида документа.", "title", "docType");
    if (isLetter(st) && st.docType) add("info", "5.9", "На деловых письмах наименование вида документа не указывается.", "title", "docType");
    if (!st.date) add("err", "5.10", "Не указана дата документа.", "meta", "date");
    if (!st.signers.filter(s => s.name || s.position).length) add("err", "5.22", "Не оформлена подпись.", "sign", "signers");
    st.signers.forEach(s => { if (s.name && normalizeName(s.name) !== s.name.trim()) add("info", "5.22", `Расшифровка подписи будет приведена к виду «${normalizeName(s.name)}».`, "sign", "signers"); });
    if (st.addressees.length > 4) add("err", "5.15", "В одном документе не должно быть более четырёх адресатов — оформите список рассылки.", "addr", "addressee");
    if (!st.addressees.length && (isLetter(st) || personal)) add("warn", "5.15", "Для письма, заявления или жалобы нужен адресат.", "addr", "addressee");
    if (st.use.etiquette && st.etiquette && !/,$/.test(st.etiquette.trim())) add("info", "5.18", "Этикетная фраза будет завершена запятой.", "body", "etiquette");
    const orgFirst = String(st.org.name || "").split("\n").map(x => x.trim()).filter(Boolean)[0] || "";
    if (st.place && orgFirst && orgFirst.toLowerCase().includes(st.place.trim().toLowerCase()))
      add("info", "5.13", "Место составления уже есть в наименовании организации — реквизит 13 можно не указывать.", "meta", "place");
    if (st.attachments.on && st.attachments.items.length && noAttMark(st))
      add("warn", "5.19", "У распорядительных документов, положений, инструкций, договоров, планов и отчётов отметка о приложении не оформляется: укажите «(приложение 1)» в тексте и включите первый лист приложения.", "attach", "attach");
    if (![12, 13, 14].includes(+st.pt)) add("warn", "3.3", "Рекомендованы размеры шрифта 12, 13, 14.", "format");
    if (![1, 1.5].includes(+st.spacing)) add("warn", "3.4", "Текст печатается через 1—1,5 межстрочных интервала.", "format");
    if (st.longStorage) add("ok", "6.1", "Левое поле 30 мм — для документов со сроком хранения свыше 10 лет.", "format");
    else add("info", "6.1", "Левое поле 20 мм допустимо; при хранении свыше 10 лет требуется 30 мм.", "format");
    const lines = [];
    if (st.use.orgName) {
      if (st.org.name) lines.push(...st.org.name.split("\n"));
      if (st.org.short) lines.push(`(${st.org.short})`);
    }
    st.addressees.forEach(a => lines.push(...String(a.lines || "").split("\n")));
    const over = lines.filter(l => l.trim() && measureMm(l.trim(), st.font, st.pt, false) > zone);
    if (over.length) add("warn", "3.5", `Строки реквизитов длиннее ${zone} мм (${over.length} шт.) — перенесите слова вручную.`, "blank", "orgName");
    if (st.blocks.filter(b => /^\d+(\.\d+){3,}\s/.test(b.text || "")).length) add("warn", "5.18", "Уровней рубрикации текста не должно быть более четырёх.", "body");
    const logoType = st.emblem?.type || "emblem";
    if (st.emblem && logoType === "tm") add("ok", "5.3", "Товарный знак (03): по центру верхнего поля или слева на уровне наименования организации.", "blank", "emblem");
    else if (st.emblem && logoType === "herb") add("ok", "5.1", "Герб (01) — по центру верхнего поля, 10 мм от края. Герб и эмблема одновременно не допускаются.", "blank", "emblem");
    else if (st.emblem) add("ok", "5.2", "Эмблема (02) — по центру верхнего поля, 10 мм от края. Герб и эмблема одновременно не допускаются.", "blank", "emblem");
    if (st.qr) add("ok", "5.31", "Штрих-код (QR-код) размещается в правом нижнем углу первого листа.", "marks", "qr");
    if (st.ep.on && st.ep.kind !== "simple" && (!st.ep.owner || !st.ep.from || !st.ep.to || (st.ep.kind === "uq" && !st.ep.cert)))
      add("warn", "5.23", st.ep.kind === "uq"
        ? "Отметка об усиленной квалифицированной ЭП: нужны номер сертификата, владелец и срок действия."
        : "Отметка об усиленной неквалифицированной ЭП: нужны владелец и срок действия (номер сертификата — если есть).", "sign", "ep");
    if (st.salutation && /[А-ЯЁ]\.\s?[А-ЯЁ]\./.test(st.salutation)) add("warn", "5.18", "В обращении инициалы не указываются — только имя и отчество либо «господин …».", "body", "salutation");
    if (st.executor.on && !st.executor.phone) add("warn", "5.25", "Отметка об исполнителе включает номер телефона.", "marks", "executor");
    if (st.blocks.filter(b => (b.text || "").trim()).length === 0) add("err", "5.18", "Текст документа пуст.", "body", "text");
    return out;
  }

  /* ——— Текст ⇄ блоки (разметка «Markdown-lite») ———
     Пустая строка — граница блоков. # и ## — заголовки, «1.» — нумерованный, «-» — список,
     строка ПРОПИСНЫМИ с двоеточием (ПРИКАЗЫВАЮ:) — распорядительное слово. */
  const CMD_RE = /^[А-ЯЁ][А-ЯЁ\s]{2,38}:$/;
  function blockFromLine(l) {
    let m;
    if ((m = /^#{1}\s+(.+)$/.exec(l))) return { id: uid(), type: "h1", text: m[1].trim(), runs: null, bold: true };
    if ((m = /^#{2,6}\s+(.+)$/.exec(l))) return { id: uid(), type: "h2", text: m[1].trim(), runs: null, bold: true };
    if ((m = /^[-–—*•]\s+(.+)$/.exec(l))) return { id: uid(), type: "li", text: m[1].trim(), runs: null, bold: false };
    if ((m = /^(\d{1,3})[.)]\s+(.+)$/.exec(l))) return { id: uid(), type: "num", text: m[2].trim(), runs: null, bold: false, n: +m[1] };
    if (CMD_RE.test(l)) return { id: uid(), type: "cmd", text: l, runs: null, bold: true };
    return { id: uid(), type: "p", text: l, runs: null, bold: false };
  }
  /* Из сплошного текста: если есть пустые строки — это границы абзацев, одиночные переносы
     внутри абзаца считаются «жёсткими» переносами из PDF/почты и склеиваются. */
  function blocksFromText(text) {
    const t = String(text || "").replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/ /g, " ");
    const hasBlank = /\n[ \t]*\n/.test(t);
    const out = [];
    const marker = /^(#{1,6}\s|[-–—*•]\s|\d{1,3}[.)]\s)/;
    if (!hasBlank) {
      t.split("\n").map(l => l.trim()).filter(Boolean).forEach(l => out.push(blockFromLine(l)));
      return out;
    }
    t.split(/\n[ \t]*\n+/).forEach(par => {
      const lines = par.split("\n").map(l => l.trim()).filter(Boolean);
      if (!lines.length) return;
      let cur = null;
      lines.forEach(l => {
        if (!cur || marker.test(l) || CMD_RE.test(l) || (cur && CMD_RE.test(cur))) { if (cur) out.push(blockFromLine(cur)); cur = l; }
        else cur += " " + l;
      });
      if (cur) out.push(blockFromLine(cur));
    });
    return out;
  }
  /* Редактор текста: каждая непустая строка — отдельный блок (Enter = новый абзац) */
  function blocksFromLines(text) {
    return String(text || "").replace(/\r\n?/g, "\n").split("\n").map(l => l.trim()).filter(Boolean).map(blockFromLine);
  }
  function blocksToText(blocks) {
    let n = 0;
    return (blocks || []).map(b => {
      const t = (b.text || "").trim();
      if (b.type === "num") { n = b.n || n + 1; return `${n}. ${t}`; }
      n = 0;
      if (b.type === "h1") return `# ${t}`;
      if (b.type === "h2") return `## ${t}`;
      if (b.type === "li") return `- ${t}`;
      return t;
    }).join("\n\n");
  }

  /* Блоки из HTML (Word, Google Docs, сайты): заголовки, списки, абзацы */
  function blocksFromHTML(html) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const blocks = [];
    const textOf = el => (el.textContent || "").replace(/\s+/g, " ").trim();
    const walk = root => {
      [...root.children].forEach(el => {
        const tag = el.tagName;
        if (/^(SCRIPT|STYLE|SVG)$/.test(tag)) return;
        if (tag === "UL" || tag === "OL") {
          [...el.children].filter(c => c.tagName === "LI").forEach((li, i) => {
            const t = textOf(li); if (t) blocks.push({ id: uid(), type: tag === "OL" ? "num" : "li", text: t, runs: null, bold: false, n: tag === "OL" ? i + 1 : undefined });
          });
        } else if (/^H[1-6]$/.test(tag)) { const t = textOf(el); if (t) blocks.push({ id: uid(), type: +tag[1] <= 2 ? "h1" : "h2", text: t, runs: null, bold: true }); }
        else if (/^(P|DIV|BLOCKQUOTE|PRE|SECTION|ARTICLE|BODY|TABLE|TBODY|TR|TD)$/.test(tag)) {
          if (el.querySelector("p,div,ul,ol,h1,h2,h3,h4,tr")) walk(el);
          else { const t = textOf(el); if (t) blocks.push(blockFromLine(t)); }
        }
      });
    };
    walk(doc.body);
    return blocks;
  }

  const wordCount = s => (String(s || "").match(/[A-Za-zА-Яа-яЁё0-9]+(?:[-'’][A-Za-zА-Яа-яЁё0-9]+)*/g) || []).length;

  function fileTitle(st) {
    const base = (st.title || docTypeText(st) || "Документ").replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70);
    const d = st.date ? ` ${formatDate(st.date, "digits")}` : "";
    const n = st.number ? ` №${st.number}`.replace(/[\\/:*?"<>|]+/g, "-") : "";
    return `${base}${n}${d}`;
  }
  function docName(st) {
    const first = (st.title || "").trim() || (st.blocks.find(b => (b.text || "").trim()) || {}).text || "";
    return first ? first.slice(0, 80) : "Без названия";
  }

  const api = {
    STD, MONTHS, KINDS, KIND_SHORT, DOC_TYPE_BY_KIND, FONTS, FONT_STACK,
    mmTwip, mmPx, uid, todayISO, clone, esc, formatDate, isoFromAny, normalizeName, normalizeEtiquette,
    isLetter, isPersonalDoc, noDocType, noPlace, docTypeText, noAttMark, ATT_REF_BY_TYPE,
    defaultUse, defaultState, migrate, exampleState, measureMm, validate,
    CMD_RE, blockFromLine, blocksFromLines, blocksFromText, blocksToText, blocksFromHTML, wordCount, fileTitle, docName
  };
  if (G) G.model = api; else module.exports = api;
})();
