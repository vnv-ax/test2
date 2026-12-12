/* Проверки реквизитов по ГОСТ Р 7.0.97-2025 (запуск: node tests/gost.test.js) */
const M = require("../js/model.js"), L = require("../js/layout.js");
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log("FAIL:", m); } };
const text = lay => JSON.stringify(lay.items);
const base = (kind = "letter") => { const s = M.exampleState(kind); return s; };

let s = base("order"); s.approval = { ...s.approval, on: true, kind: "document", word: "УТВЕРЖДАЮ", docKind: "приказом", org: "АО «Профиль»", docDate: "2025-04-15", docNumber: "82" };
let t = text(L.buildLayout(s));
ok(t.includes("УТВЕРЖДЕНО") && !t.includes("УТВЕРЖДАЮ"), "5.16: для распорядительного документа — «УТВЕРЖДЕНО», а не «УТВЕРЖДАЮ»");
ok(t.includes("приказом АО «Профиль»") && t.includes("от 15 апреля 2025 г. № 82"), "5.16: «приказом … от … № …»");

s = base("letter"); s.signers = [{ id: "a", position: "Генеральный директор", name: "Петров Пётр Петрович", includeOrg: true }];
t = text(L.buildLayout(s));
ok(t.includes("П.П. Петров"), "5.22: расшифровка «П.П. Петров»");
ok(t.includes('"text":"ООО «Ромашка»"'), "5.22: организация отдельной строкой в должности");

s = base("letter"); s.use.orgPosition = true; s.org.position = "Генеральный директор";
t = text(L.buildLayout(s));
const sig = L.buildLayout(s).items.filter(i => i.rq === "signers");
ok(sig.every(p => !(p.runs || []).some(r => r.text === "Генеральный директор")), "5.22: на бланке должностного лица должность в подписи не повторяется");

s = base("letter"); s.attachments = { on: true, namedInText: false, sheets: false, items: [{ id: "1", title: "Положение об Управлении", pages: "5", copies: "1" }] };
t = text(L.buildLayout(s));
ok(t.includes("Приложение: Положение об Управлении на 5 л. в 1 экз."), "5.19: одно приложение — в одну строку");
s.attachments.items.push({ id: "2", title: "Смета", pages: "2", copies: "1" });
t = text(L.buildLayout(s)); ok(t.includes("Приложения:") && t.includes("1. Положение") && t.includes("2. Смета"), "5.19: несколько приложений — нумерованный список");
s = base("order"); s.attachments = { on: true, namedInText: false, sheets: false, items: [{ id: "1", title: "План", pages: "1", copies: "1" }] };
t = text(L.buildLayout(s)); ok(!t.includes("Приложение:"), "5.19: у приказа отметка о приложении не оформляется");

s = base("letter"); s.toFile = { on: true, no: "01-18", year: "2024", position: "Зав. отделом", date: "2024-05-05" };
t = text(L.buildLayout(s)); ok(t.includes("В дело № 01-18 за 2024 г.") && t.includes("__________"), "5.30: «В дело» с подписью");

s = base("letter"); s.executor = { on: true, fio: "Забелин И.А.", unit: "", position: "", phone: "+7(495) 924-45-67", email: "", asFooter: true };
const lay = L.buildLayout(s); ok(lay.footer.executor.length === 2 && lay.page.mB === 20, "5.25: исполнитель на последнем листе, нижнее поле не раздувается");

s = base("letter"); s.salutation = "Уважаемый А.В.!";
ok(M.validate(s).some(v => v.clause === "5.18" && /инициалы/.test(v.text)), "5.18: в обращении нет инициалов");
s = base("letter"); s.title = ""; ok(!M.validate(s).some(v => v.level === "err" && v.clause === "5.17"), "5.17: отсутствие заголовка — не ошибка");
s = base("letter"); s.ep = { on: true, kind: "un", cert: "", owner: "Иванов И.И.", from: "2025-01-01", to: "2026-01-01", signedAt: "", custom: "" };
ok(!M.validate(s).some(v => v.clause === "5.23"), "5.23: у неквалифицированной ЭП сертификат — не обязателен");
s = base("order"); s.addressees = [];
const ghosts = L.buildLayout(M.defaultState("other"), { ghosts: true }).items.filter(i => i.type === "ghost" && i.rq === "addressee");
ok(ghosts.length === 0, "кроме записок, призрак адресата для «Другого» не нужен");
const note = M.defaultState("other"); note.docType = "Служебная записка";
ok(L.buildLayout(note, { ghosts: true }).items.some(i => i.type === "ghost" && i.rq === "addressee"), "5.15: для служебной записки поле адресата есть");
{ // выбор вида грифа в интерфейсе задаёт корректное слово
  const src = require("fs").readFileSync(__dirname + "/../js/app.js", "utf8");
  ok(!/"УТВЕРЖДА"|base \+ "НО"/.test(src), "app.js: слово грифа не собирается из обрезка");
}
console.log(fails ? `\n${fails} проверок не пройдено` : "Все проверки ГОСТ пройдены"); process.exit(fails ? 1 : 0);
