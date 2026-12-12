/* ГОСТРУКТОР · smart.js
   «Умная вставка»: из сплошного текста письма, приказа, заявления достаёт реквизиты
   (организацию, адресата, дату и номер, заголовок, подпись, исполнителя…) и оставляет в теле только текст.
   Работает без сети и без DOM — разбор по правилам русского делопроизводства. */
(function () {
  const G = typeof window !== "undefined" ? (window.GS = window.GS || {}) : null;
  const M = G ? G.model : require("./model.js");
  const { uid, isoFromAny, normalizeName, blocksFromText, MONTHS } = M;

  const NB = "(?![А-Яа-яЁё])";   // конец слова (\b в JS не знает кириллицу)
  const MON = MONTHS.join("|");
  const DATE_S = `(?:\\d{1,2}[./]\\d{1,2}[./]\\d{4}|\\d{1,2}\\s+(?:${MON})\\s+\\d{4})(?:\\s*(?:г\\.?|года))?`;
  const DATE_RE = new RegExp(`^${DATE_S}$`, "i");
  const DATE_FIND = new RegExp(DATE_S, "i");
  const NUM_S = "[^\\s,;]+";

  const ORG_RE = /^(общество с ограниченной ответственностью|акционерное общество|публичное акционерное общество|закрытое акционерное общество|открытое акционерное общество|ООО|АО|ПАО|ЗАО|ОАО|НКО|ИП|ФГУП|ФГБУ|ФГАУ|ФГБОУ|ГБУ|ГАУ|МБУ|МАУ|МБОУ|МКУ|ГБОУ|АНО|ТСЖ|ТСН|СНТ|ГУП|МУП|Министерство|Правительство|Администрация|Федеральная служба|Федеральное агентство|Федеральное государственное|Государственное|Муниципальное|Департамент|Комитет|Университет|Институт|Академия|Колледж|Техникум|Лицей|Гимназия|Школа|Больница|Поликлиника|Территориальн|Управление)(?![А-Яа-яЁё])/i;
  const INFO_RE = /(тел\.|тел:|телефон|e-?mail|@|ИНН|ОГРН|ОКПО|КПП|(?:^|[\s,])г\.\s|ул\.|пр-т|пр\.|д\.\s?\d|\b\d{6}\b|www\.|https?:)/i;
  const ROLE_DAT = "директору|начальнику|руководителю|председателю|главе|заведующему|заведующей|ректору|проректору|декану|президенту|министру|прокурору|губернатору|мэру|судье|управляющему|заместителю|генеральному|исполнительному|коммерческому|финансовому|техническому|главному|старшему|ведущему|уполномоченному|командиру|врио|и\\.о\\.|депутату|секретарю|помощнику|советнику|инспектору|следователю|дознавателю|мировому|нотариусу|арбитражному|главврачу|владельцу|собственнику|арендатору|арендодателю|покупателю|поставщику|подрядчику|заказчику|исполнителю|учредителю|участнику|акционеру|кредитору|должнику|страхователю|клиенту|абоненту|потребителю|начальнику|менеджеру|куратору|мастеру|ответственному|главному|учителю|классному|директору|начальнику";
  const ADDR_START = new RegExp(`^(?:кому\\s*:\\s*)?(?:(?:${ROLE_DAT})${NB}|В\\s+(?:ООО|АО|ПАО|ЗАО|ОАО|ИП|Управление|Министерство|Администрацию|Прокуратуру|Суд|Отдел|Межрайонн|Федеральн)${NB})`, "i");
  const ETIQ_RE = /^(с\s+(?:глубоким\s+|искренним\s+|неизменным\s+|наилучшими\s+)?(?:уважением|почтением|благодарностью|пожеланиями)|искренне\s+(?:ваш|Ваш)|с\s+best\s+regards|best\s+regards|заранее\s+благодарен|заранее\s+благодарны|благодарим\s+за\s+сотрудничество|благодарю\s+за\s+внимание)[^\n]{0,40}$/i;
  const SALUT_RE = /^(уважаем\S*|глубокоуважаем\S*|дорог\S*|здравствуйте|добрый\s+(?:день|вечер)|коллеги|господин\S*|госпожа)(?![А-Яа-яЁё]).{0,90}$/i;
  const POS_RE = /(директор|начальник|руководитель|председатель|заведующ|главный|заместитель|менеджер|специалист|инженер|ректор|декан|президент|управляющий|врач|бухгалтер|секретарь|генеральный|исполнительный|врио|и\.о\.|глава|мастер|учитель|преподаватель|доцент|профессор|юрист|начальник|советник|помощник|координатор|куратор|предприниматель)/i;
  const INIT_FIRST = "[А-ЯЁ]\\.\\s?[А-ЯЁ]\\.\\s?[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?";
  const SURN_FIRST = "[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?\\s+[А-ЯЁ]\\.\\s?[А-ЯЁ]\\.";
  const NAME_END = new RegExp(`(${INIT_FIRST}|${SURN_FIRST})\\s*$`);
  const NAME_ONLY = new RegExp(`^(${INIT_FIRST}|${SURN_FIRST})$`);
  const FIO_FULL = /^[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?\s+[А-ЯЁ][а-яё]+\s+[А-ЯЁ][а-яё]+$/;
  const PHONE_RE = /(\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}/;
  const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

  const TYPES = [
    ["сообщение о преступлении", "report", "СООБЩЕНИЕ О ПРЕСТУПЛЕНИИ"],
    ["приказ", "order", "ПРИКАЗ"], ["распоряжение", "instruction", "РАСПОРЯЖЕНИЕ"], ["акт", "act", "АКТ"],
    ["протокол", "protocol", "ПРОТОКОЛ"], ["договор", "contract", "ДОГОВОР"], ["положение", "regulation", "ПОЛОЖЕНИЕ"],
    ["заявление", "statement", "ЗАЯВЛЕНИЕ"], ["жалоба", "complaint", "ЖАЛОБА"]
  ];
  const OTHER_TYPES = /^(инструкция|докладная записка|служебная записка|объяснительная записка|объяснительная|справка|постановление|решение|заключение|предписание|план|отчёт|отчет|поручение|доверенность|претензия|расписка|заявка|ходатайство|рапорт|меморандум)$/i;

  const clean = s => String(s || "").replace(/[_]{2,}/g, " ").replace(/[.…]{3,}/g, " ").replace(/\(\s*подпись\s*\)/ig, " ").replace(/\s{2,}|\t+/g, " ").trim();
  const isDate = s => DATE_RE.test(s.trim());

  function parseDocument(input) {
    const text = String(input || "").replace(/\r\n?/g, "\n").replace(/ /g, " ");
    const raw = text.split("\n").map(s => s.replace(/\s+$/g, ""));
    const lines = raw.map(r => ({ r, t: r.trim() }));
    const patch = { use: {} }, found = [];
    const mark = (label) => { if (!found.includes(label)) found.push(label); };
    const take = [];            // индексы строк, ушедших в реквизиты
    const taken = new Set();
    const use = (...k) => k.forEach(x => (patch.use[x] = true));
    const nonEmpty = () => lines.map((l, i) => (l.t ? i : -1)).filter(i => i >= 0);

    /* ——— Шапка (сверху вниз) ——— */
    let i = 0;
    const next = () => { while (i < lines.length && (!lines[i].t || taken.has(i))) i++; return i < lines.length; };
    const eat = (a, b = a) => { for (let k = a; k <= b; k++) taken.add(k); };
    let guard = 0, headLimit = 40;
    let seenBody = false;
    while (!seenBody && guard++ < 60 && next() && i < headLimit) {
      const t = lines[i].t;
      let m;

      /* Организация + справочные данные — только в самом начале */
      if (!patch.org && ORG_RE.test(t) && t.length <= 130 && !/[.;]$/.test(t) && !ADDR_START.test(t) && taken.size === 0) {
        /* наименование может идти в несколько строк: «Общество с ограниченной ответственностью» / «Ромашка» */
        let name = [t], j = i + 1, last = i;
        while (j < lines.length && lines[j].t && name.length < 3 && lines[j].t.length <= 100 &&
               !/^\(/.test(lines[j].t) && !INFO_RE.test(lines[j].t) && !isDate(lines[j].t) && !ADDR_START.test(lines[j].t) &&
               (/^[«"]/.test(lines[j].t) || (/^[а-яё]/.test(lines[j].t) && !/[«"]/.test(name[name.length - 1])))) {
          name.push(lines[j].t); last = j; j++;
        }
        patch.org = { name: name.join("\n") }; use("orgName"); mark("Организация");
        eat(i, last);
        if (j < lines.length && (m = /^\(([^)]{2,60})\)$/.exec(lines[j].t))) { patch.org.short = m[1]; eat(j); j++; }
        const info = [];
        while (j < lines.length && lines[j].t && INFO_RE.test(lines[j].t) && lines[j].t.length <= 170 && info.length < 6 && !isDate(lines[j].t)) { info.push(lines[j].t); eat(j); j++; }
        if (info.length) { patch.org.info = info.join("\n"); use("orgInfo"); mark("Справочные данные"); }
        i = j; continue;
      }

      /* Вид документа: «ПРИКАЗ», «ПРИКАЗ № 5 от 12.11.2026» */
      if (!patch.docKindFound) {
        const tm = /^(.+?)(?:\s+(?:№|N|No)\s*(\S+))?(?:\s+от\s+(.+?))?$/i.exec(t);
        if (tm && t.length <= 70 && !/[.!?;]$/.test(tm[1])) {
          const word = tm[1].trim().replace(/\s+/g, " ").toLowerCase();
          const hit = TYPES.find(x => x[0] === word);
          const isCaps = tm[1] === tm[1].toUpperCase() || /^[А-ЯЁ][а-яё\s]+$/.test(tm[1]);
          if ((hit || OTHER_TYPES.test(word)) && isCaps) {
            patch.kind = hit ? hit[1] : "other";
            if (!hit) patch.docType = tm[1].trim().toUpperCase();
            patch.docKindFound = true; mark("Вид документа");
            if (tm[2]) { patch.number = tm[2]; mark("Номер"); }
            if (tm[3] && isoFromAny(tm[3])) { patch.date = isoFromAny(tm[3]); mark("Дата"); }
            eat(i); i++; continue;
          }
        }
      }

      /* Дата и номер */
      if ((m = new RegExp(`^(?:исх\\.?\\s*)?(?:от\\s+)?(${DATE_S})\\s*(?:№|N|No)\\s*(${NUM_S})\\s*$`, "i").exec(t)) ||
          (m = null)) {
        patch.date = isoFromAny(m[1].replace(/\s*(г\.?|года)$/i, "")); patch.number = m[2]; mark("Дата"); mark("Номер"); eat(i); i++; continue;
      }
      if ((m = new RegExp(`^(?:исх\\.?\\s*)?(?:№|N|No)\\s*(${NUM_S})\\s+(?:от\\s+)?(${DATE_S})\\s*$`, "i").exec(t))) {
        patch.number = m[1]; patch.date = isoFromAny(m[2].replace(/\s*(г\.?|года)$/i, "")); mark("Дата"); mark("Номер"); eat(i); i++; continue;
      }
      if ((m = new RegExp(`^(?:исх\\.?\\s*)?(?:№|N|No)\\s*(${NUM_S})\\s*$`, "i").exec(t)) && !patch.number) {
        patch.number = m[1]; mark("Номер"); eat(i); i++; continue;
      }
      if ((m = new RegExp(`^на\\s+(?:№|N|No)\\s*(${NUM_S})(?:\\s+от\\s+(${DATE_S}))?\\s*$`, "i").exec(t))) {
        patch.replyNumber = m[1]; if (m[2]) patch.replyDate = isoFromAny(m[2].replace(/\s*(г\.?|года)$/i, "")); use("reply"); mark("Ссылка на номер"); eat(i); i++; continue;
      }
      if (isDate(t) && !patch.date) {
        patch.date = isoFromAny(t.replace(/\s*(г\.?|года)$/i, "")); mark("Дата"); eat(i); i++; continue;
      }
      if ((m = /^(?:г\.\s*)?([А-ЯЁ][а-яё]+(?:[ -][А-ЯЁ][а-яё]+)?)$/.exec(t)) && /^г\.\s/.test(t) && !patch.place) {
        patch.place = m[1]; use("place"); mark("Место составления"); eat(i); i++; continue;
      }

      /* Гриф «УТВЕРЖДАЮ» / «СОГЛАСОВАНО» */
      if ((m = /^(УТВЕРЖДАЮ|УТВЕРЖДЕНО|УТВЕРЖДЁН|УТВЕРЖДЕН|СОГЛАСОВАНО|СОГЛАСОВАНЫ)\s*:?$/i.exec(t))) {
        const key = /^согл/i.test(m[1]) ? "agreement" : "approval";
        let j = i + 1; const pos = []; let name = "", date = "";
        while (j < lines.length && lines[j].t && pos.length < 5) {
          const c = clean(lines[j].t);
          if (isDate(c)) date = isoFromAny(c.replace(/\s*(г\.?|года)$/i, ""));
          else if (NAME_ONLY.test(c) || NAME_END.test(c)) { const nm = NAME_END.exec(c); name = nm[1]; const rest = c.slice(0, nm.index).trim(); if (rest) pos.push(rest); }
          else if (/^[_\s]+$/.test(lines[j].t)) { /* пустая линия подписи */ }
          else pos.push(c);
          j++;
        }
        patch[key] = { on: true, kind: "person", word: m[1].toUpperCase(), position: pos.join("\n"), name, date };
        if (key === "agreement") patch[key].place = "top";
        mark(key === "agreement" ? "Гриф согласования" : "Гриф утверждения"); eat(i, j - 1); i = j; continue;
      }

      /* Адресат(ы) */
      if (ADDR_START.test(t) && (patch.addressees || []).length < 4) {
        const block = []; let j = i;
        while (j < lines.length && lines[j].t && block.length < 6 && !/^от\s/i.test(lines[j].t) && !/^(о|об|обо)\s/i.test(lines[j].t) && !SALUT_RE.test(lines[j].t) && !isDate(lines[j].t)) {
          block.push(lines[j].t.replace(/^кому\s*:\s*/i, "")); j++;
        }
        if (block.length && block.every(x => x.length <= 100)) {
          (patch.addressees = patch.addressees || []).push({ id: uid(), lines: block.join("\n"), address: "" });
          mark("Адресат"); eat(i, j - 1); i = j; continue;
        }
      }
      /* «от кого» — у заявлений и жалоб */
      if (/^от\s+\S/.test(t) && !patch.sender && !/^от\s+\d/.test(t)) {
        const block = []; let j = i;
        while (j < lines.length && lines[j].t && block.length < 7 && !/^(о|об|обо)\s/i.test(lines[j].t)) { block.push(lines[j].t); j++; }
        patch.sender = block.join("\n"); use("sender"); mark("От кого"); eat(i, j - 1); i = j; continue;
      }

      /* Заголовок к тексту: «О …» */
      if (!patch.title && (m = /^(?:тема\s*(?:письма)?\s*:\s*)?((?:о|об|обо)\s+[а-яёА-ЯЁ«"].*)$/i.exec(t)) && m[1].length <= 170 && !/[.;]$/.test(m[1])) {
        let title = m[1], j = i + 1;
        if (j < lines.length && lines[j].t && lines[j].t.length <= 90 && /^[а-яё]/.test(lines[j].t) && !/[.!?]$/.test(title) && (j + 1 >= lines.length || !lines[j + 1].t)) { title += "\n" + lines[j].t; j++; }
        patch.title = title; use("title"); mark("Заголовок"); eat(i, j - 1); i = j; continue;
      }
      if (!patch.title && (m = /^тема\s*(?:письма)?\s*:\s*(.{3,160})$/i.exec(t))) {
        patch.title = m[1].trim(); use("title"); mark("Заголовок"); eat(i); i++; continue;
      }

      /* Обращение */
      if (!patch.salutation && SALUT_RE.test(t) && /[!,]$|^здравствуйте|^добрый/i.test(t)) {
        patch.salutation = t; use("salutation"); mark("Обращение"); eat(i); i++; continue;
      }
      seenBody = true;
    }

    /* ——— Подвал (снизу вверх) ——— */
    let j = lines.length - 1;
    const prevLine = () => { while (j >= 0 && (!lines[j].t || taken.has(j))) j--; return j >= 0; };
    const fio = s => { const n = normalizeName(s.replace(/[,.;]+$/, "")); return n; };
    let tailGuard = 0, signersTail = [];
    while (tailGuard++ < 30 && prevLine()) {
      const t = lines[j].t;
      let m;
      /* Исполнитель */
      if ((m = /^(?:исп(?:олнитель|олн)?\.?|исполнитель)\s*[:.]?\s*(.+)$/i.exec(t))) {
        const ex = { on: true, fio: "", unit: "", position: "", phone: "", email: "", asFooter: false };
        const ph = PHONE_RE.exec(m[1]) || /тел\.?\s*:?\s*([\d\s()+-]{7,})/i.exec(m[1]); const em = EMAIL_RE.exec(m[1]);
        if (ph) ex.phone = ph[0].replace(/^тел\.?\s*:?\s*/i, "").trim(); if (em) ex.email = em[0];
        ex.fio = m[1].replace(PHONE_RE, "").replace(EMAIL_RE, "").replace(/тел\.?\s*:?/ig, "").replace(/[,;]\s*$/g, "").replace(/\s{2,}/g, " ").trim().replace(/[,;]+$/, "");
        patch.executor = ex; mark("Исполнитель"); eat(j); j--; continue;
      }
      if (PHONE_RE.test(t) && t.length <= 70 && /^(тел|\+7|8[\s(])/i.test(t) || (EMAIL_RE.test(t) && t.length <= 50 && !/\s{2}/.test(t) && !patch.executor)) {
        /* контакт исполнителя отдельной строкой + ФИО выше */
        const ph = PHONE_RE.exec(t), em = EMAIL_RE.exec(t);
        let k = j - 1; while (k >= 0 && (!lines[k].t || taken.has(k))) k--;
        if (k >= 0 && (FIO_FULL.test(lines[k].t) || NAME_ONLY.test(lines[k].t))) {
          patch.executor = { on: true, fio: lines[k].t, unit: "", position: "", phone: ph ? ph[0] : "", email: em ? em[0] : "", asFooter: false };
          mark("Исполнитель"); eat(k, j); j = k - 1; continue;
        }
      }
      /* МП */
      if (/^(м\.?\s?п\.?|место печати)$/i.test(t)) { patch.seal = true; mark("Место печати"); eat(j); j--; continue; }
      /* Подпись: «Должность … И.О. Фамилия», в заявлении — «дата ___ И.О. Фамилия» */
      const ct = clean(t), nm = NAME_END.exec(ct);
      if (nm && (ct.length === nm[0].length || POS_RE.test(ct) || /\s{2,}|\t|_{2,}|\.{3,}/.test(t) || new RegExp(`^${DATE_S}`, "i").test(ct))) {
        let pos = ct.slice(0, nm.index).trim().replace(/[,\s]+$/, "");
        const dm = new RegExp(`^(${DATE_S})\\s*(.*)$`, "i").exec(pos);
        if (dm) { if (!patch.date) patch.date = isoFromAny(dm[1].replace(/\s*(г\\.?|года)$/i, "")); pos = dm[2].trim(); mark("Дата"); }
        let posLines = pos ? [pos] : [];
        if (!pos) {
          /* должность — строкой(ами) сразу выше, без пустой строки: «Генеральный директор» / «ООО «Ромашка»» */
          let k = j - 1; const grab = [];
          while (k >= 0 && lines[k].t && !taken.has(k) && lines[k].t.length <= 90 && grab.length < 3 && !NAME_END.test(clean(lines[k].t)) &&
                 (POS_RE.test(lines[k].t) || ORG_RE.test(lines[k].t) || /^[«"(]/.test(lines[k].t)) && !/[.:;]$/.test(lines[k].t)) { grab.unshift(lines[k].t); k--; }
          if (grab.some(x => POS_RE.test(x))) { posLines = grab; eat(k + 1, j - 1); }
        }
        signersTail.unshift({ id: uid(), position: posLines.join("\n"), name: nm[1].replace(/\s+/g, " "), includeOrg: false, equal: false });
        eat(j); mark("Подпись"); j--;
        continue;
      }
      /* Приложение: «Приложение: …» и строки списка ниже */
      if (/^приложени[ея](?![А-Яа-яЁё])\s*[:.]?/i.test(t) || (/^\d+[.)]\s/.test(t) && /(?:^|\s)на\s+\d+\s+л\./i.test(t))) {
        let k = -1;
        for (let q = j; q >= 0 && j - q <= 12; q--) {
          if (!lines[q].t || taken.has(q)) break;
          if (/^приложени[ея](?![А-Яа-яЁё])\s*[:.]?/i.test(lines[q].t)) { k = q; break; }
        }
        if (k >= 0) {
          const rows = []; const head = lines[k].t.replace(/^приложени[ея](?![А-Яа-яЁё])\s*[:.]?\s*/i, "").trim();
          if (head) rows.push(head);
          for (let q = k + 1; q <= j; q++) if (lines[q].t) rows.push(lines[q].t);
          const items = rows.map(rw => {
            const pg = /(?:^|\s)на\s+(\d+)\s+л\./i.exec(rw), cp = /(?:^|\s)в\s+(\d+)\s+экз\./i.exec(rw);
            const title = rw.replace(/^\d+[.)]\s*/, "").replace(/\s*на\s+\d+\s+л\.?/i, "").replace(/\s*в\s+\d+\s+экз\.?/i, "").replace(/[,;.\s]+$/, "").trim();
            return { id: uid(), title, pages: pg ? pg[1] : "", copies: cp ? cp[1] : "", firstOnly: false, bound: false };
          }).filter(x => x.title || x.pages);
          patch.attachments = { on: true, namedInText: false, sheets: false, items };
          mark("Приложение"); eat(k, j); j = k - 1; continue;
        }
      }
      /* Этикетная фраза */
      if (ETIQ_RE.test(t.replace(/[.!]+$/, "")) && t.length <= 70) { patch.etiquette = t.replace(/[.!]+$/, ""); use("etiquette"); mark("Этикетная фраза"); eat(j); j--; continue; }
      break;
    }
    if (signersTail.length) patch.signers = signersTail;

    /* Вид документа по смыслу, если в начале его не было */
    if (!patch.kind) {
      if (patch.sender && patch.addressees) patch.kind = /^\s*жалоб|обжалу/i.test(text) ? "complaint" : "statement";
    }

    /* ——— Тело ——— */
    const body = [];
    lines.forEach((l, k) => { if (!taken.has(k)) body.push(l.r); });
    while (body.length && !body[0].trim()) body.shift();
    while (body.length && !body[body.length - 1].trim()) body.pop();
    const blocks = blocksFromText(body.join("\n"));
    delete patch.docKindFound;
    if (!Object.keys(patch.use).length) delete patch.use;
    return { patch, blocks, found };
  }

  /* Что именно можно подставить в документ из результата разбора. Возвращает новый набор. */
  function applyParsed(st, parsed, opts = {}) {
    const s = M.clone(st);
    const p = parsed.patch || {};
    if (p.kind && p.kind !== s.kind) {
      s.kind = p.kind; s.layout = p.kind === "letter" ? "corner" : "long";
      const u = M.defaultUse(p.kind); s.use = Object.assign(u, s.use, { place: u.place, sender: u.sender, title: u.title });
    }
    if (p.docType) s.docType = p.docType;
    ["date", "number", "place", "replyNumber", "replyDate", "title", "salutation", "etiquette", "sender"].forEach(k => { if (p[k]) s[k] = p[k]; });
    if (p.org) { s.org = Object.assign({}, s.org, p.org); }
    ["addressees", "signers"].forEach(k => { if (p[k] && p[k].length) s[k] = p[k]; });
    ["approval", "agreement", "attachments", "executor"].forEach(k => { if (p[k]) s[k] = Object.assign({}, s[k], p[k]); });
    if (p.seal) s.seal = true;
    if (p.use) Object.assign(s.use, p.use);
    if (p.kind === "order" || p.kind === "instruction") s.attachments.on = s.attachments.on && !M.noAttMark(s);
    if (opts.append) s.blocks = [...(s.blocks || []), ...parsed.blocks];
    else s.blocks = parsed.blocks;
    return s;
  }

  const api = { parseDocument, applyParsed };
  if (G) G.smart = api; else module.exports = api;
})();
