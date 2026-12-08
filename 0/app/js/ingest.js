// ————————————————————————————————————————————————
// ingest.js — всё, что кладёт текст на лист: диктофон и скан.
// Диктофон пишет прямо в курсор того листа, где вы сейчас работаете
// (основной текст или план). Скан — распознанный текст в конец правого листа.
// ————————————————————————————————————————————————

import { toast } from "./common.js";
import { ctx, activeEditor, activeName } from "./ctx.js";
import { getSetting } from "./settings.js";
import { openPlan, flushPlan } from "./panel.js";
import { ocrFile, ocrValid } from "./ocr.js";
import { asrState, ensureModel, isRecording, transcribe, startRecording, stopRecording } from "./dictate.js";

const $ = id => document.getElementById(id);
const live = $("live"), liveTag = $("liveTag"), liveText = $("liveText"), liveBar = $("liveBar"), liveStop = $("liveStop"), liveDot = $("liveDot");
const btnDict = $("btnDict");
const NAMES = { main: "Текст", plan: "План" };

// ————— Вставка в курсор —————
function prevChar(ed) {
  const { from } = ed.state.selection;
  const $f = ed.state.doc.resolve(from);
  if (from <= $f.start()) return "";
  return ed.state.doc.textBetween(from - 1, from, "\n", "\n");
}
function lineBefore(ed) {
  const { from } = ed.state.selection;
  const $f = ed.state.doc.resolve(from);
  return ed.state.doc.textBetween($f.start(), from, "\n", "\n");
}

// В JS \b не понимает кириллицу — границы слов задаём через \p{L}
const B = "(?<![\\p{L}])", E = "(?![\\p{L}])";
const mk = (words, lead) => new RegExp((lead ? "\\s*" : "") + B + "(?:" + words + ")" + E, "giu");
const CMDS = [
  [mk("новый абзац|новая строка|с новой строки", true), "\n"],
  [mk("точка с запятой", true), ";"],
  [mk("вопросительный знак", true), "?"],
  [mk("восклицательный знак", true), "!"],
  [mk("многоточие", true), "…"],
  [mk("двоеточие", true), ":"],
  [mk("запятая", true), ","],
  [mk("точка", true), "."],
  [new RegExp("\\s+" + B + "тире" + E + "\\s*", "giu"), " — "]
];

function applyCommands(s) {
  for (const [re, rep] of CMDS) s = s.replace(re, rep);
  return s;
}

// Как в старой версии («Оформлять предложения»): лишние пробелы и пробелы
// перед знаками убираются, после знака конца предложения — заглавная.
function styleSentences(text) {
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.;:!?…])/g, "$1")
    .replace(/(^|[^.!?…\n]\n|[.!?…]\s+)([a-zа-яё]+)/g, (m, p, w) => p + (/[а-яё]/.test(w[0]) ? w[0].toLocaleUpperCase("ru") : w[0].toUpperCase()) + w.slice(1))
    .replace(/\n+/g, "\n");
}

function insertDictated(ed, raw) {
  let text = String(raw || "").trim();
  if (!text) return;
  if (getSetting("voiceCmd")) text = applyCommands(text);
  text = styleSentences(text);
  const parts = text.split("\n");
  parts.forEach((part, idx) => {
    if (idx > 0) ed.commands.splitBlock();
    part = part.trim();
    if (!part) return;
    const prev = prevChar(ed);
    const line = lineBefore(ed).trimEnd();
    // начало предложения — с заглавной
    const startOfSentence = !line || /[.!?…]$/.test(line);
    if (startOfSentence) part = part.charAt(0).toLocaleUpperCase("ru") + part.slice(1);
    // законченное предложение — с точкой
    if (!/[.!?……]$/.test(part)) part += ".";
    // пробел между кусками, но не перед знаком препинания
    const needSpace = prev && !/[\s («„\n]/.test(prev) && !/^[.,;:!?…)»]/.test(part);
    ed.commands.insertContent({ type: "text", text: (needSpace ? " " : "") + part });
  });
}

// ————— Диктофон —————
// Распознавание локальное (модель GigaAM в dictate.js): звук не покидает
// компьютер. Текст встаёт в курсор после остановки записи.
let on = false, busy = false, recTimer = 0, recSeconds = 0;
const REC_HINT = " — говорите, текст встанет после остановки";

function showLive(tag, text, bar) {
  live.hidden = false;
  liveTag.textContent = tag;
  liveText.textContent = text || "";
  liveBar.hidden = !bar;
  liveDot.hidden = bar;
  liveStop.hidden = bar;
}
function hideLive() { live.hidden = true; }

function tick() {
  recSeconds++;
  const m = String(Math.floor(recSeconds / 60)).padStart(2, "0");
  const s = String(recSeconds % 60).padStart(2, "0");
  liveText.textContent = `${m}:${s}${REC_HINT}`;
}

function setDict(state) {
  on = state;
  btnDict.classList.toggle("rec", state);
  btnDict.setAttribute("aria-pressed", String(state));
  clearInterval(recTimer);
  if (state) {
    recSeconds = 0;
    showLive("Запись · " + NAMES[activeName()], "0:00" + REC_HINT, false);
    recTimer = setInterval(tick, 1e3);
  } else if (!ocrBusy && !busy) hideLive();
}

async function startDict() {
  // курсор ставят в нужный лист — в основной текст или в план
  const ed = activeEditor();
  ed.chain().focus().setTextSelection(ed.state.selection.to).run();
  busy = true;
  try {
    // Скачивается модель только из «Ещё»: нажатие на ленту сеть не трогает.
    if (asrState().state !== "ready") {
      showLive("Диктовка", "готовлю модель…", true);
      await ensureModel(false);
    }
    await startRecording(rms => { liveDot.style.transform = `scale(${(1 + Math.min(1, rms * 8)).toFixed(2)})`; });
    busy = false;
    setDict(true);
  } catch (err) {
    busy = false;
    hideLive();
    toast(err?.message || String(err), 4200);
  }
}

async function stopDict() {
  const wasOn = on;
  setDict(false);
  liveDot.style.transform = "";
  const audio = await stopRecording().catch(() => null);
  if (!wasOn || !audio) return;
  if (audio.length < 16e3 * .4) return toast("Запись слишком короткая");
  busy = true;
  showLive("Диктовка", "распознаю…", true);
  try {
    const text = await transcribe(audio, (part, total) => {
      if (total > 1) liveText.textContent = `распознаю — часть ${part} из ${total}…`;
    });
    if (text) insertDictated(activeEditor(), text); else toast("Речь не распознана");
  } catch (err) {
    console.warn("[t] диктовка:", err);
    toast("Не удалось распознать запись: " + (err?.message || err), 4000);
  } finally {
    busy = false;
    if (!on && !ocrBusy) hideLive();
  }
}

btnDict.addEventListener("click", () => { if (busy) return; on ? stopDict() : startDict(); });
liveStop.addEventListener("click", () => { if (on) stopDict(); });

// ————— Скан: фото или PDF → конец правого листа —————
// Движок — как в старой версии (ocr.js). Язык пакета выбирается в «Ещё».
let ocrBusy = false;

function scanProgress(frac, text) {
  if (frac != null) { liveBar.hidden = false; liveBar.classList.add("fill"); liveBar.style.setProperty("--p", Math.round(frac * 100) + "%"); }
  else { liveBar.classList.remove("fill"); }
  if (text) liveText.textContent = text;
}

async function runOcr(file) {
  if (ocrBusy) return;
  ocrBusy = true;
  if (!ctx.plan) { ocrBusy = false; return toast("Правый лист ещё не готов — подождите мгновение", 2600); }
  showLive("Скан", "готовлю движок распознавания…", true);
  liveBar.classList.remove("fill");
  try {
    const r = await ocrFile(file, {
      download: (f, t) => scanProgress(f, t),
      status: t => scanProgress(null, t)
    });
    const text = String(r.text || "").trim();
    if (!text) return toast("Текст не найден — попробуйте более чёткий скан", 3200);
    const paras = text.split(/\n{2,}/).map(p => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
    if (!paras.length) return toast("Текст не найден — попробуйте более чёткий скан", 3200);
    if (!ctx.planOpen) openPlan();
    // в самый конец текста правого листа, пустой строкой отделено от написанного
    ctx.plan.chain().insertContentAt(ctx.plan.state.doc.content.size, [
      { type: "paragraph" }, ...paras.map(p => ({ type: "paragraph", content: [{ type: "text", text: p }] }))
    ]).run();
    flushPlan();
    toast(`Распознано знаков: ${text.length} · лист: План · ${r.seconds.toFixed(1)} с`, 3600);
  } catch (err) {
    console.warn("[t] скан:", err);
    toast("Скан не распознался: " + (err?.message || err), 4600);
  } finally {
    liveBar.classList.remove("fill");
    ocrBusy = false;
    if (on) setDict(true); else hideLive();
  }
}

export function scanFile(file) {
  if (!file) return;
  if (!ocrValid(file)) return toast("Нужен файл PDF, JPG, PNG или WEBP", 2600);
  runOcr(file);
}

$("btnScan").addEventListener("click", () => $("scanFile").click());
$("scanFile").addEventListener("change", () => {
  const f = $("scanFile").files && $("scanFile").files[0];
  scanFile(f);
  $("scanFile").value = "";
});

// перетащить фото или PDF на любой лист — текст ляжет в конец правого
const appEl = $("app");
["dragover", "dragenter"].forEach(ev => $("workspace").addEventListener(ev, e => {
  if (!e.dataTransfer || ![...(e.dataTransfer.types || [])].includes("Files")) return;
  e.preventDefault();
  appEl.classList.add("drag");
}));
$("workspace").addEventListener("dragleave", e => { if (!e.relatedTarget) appEl.classList.remove("drag"); });
$("workspace").addEventListener("drop", e => {
  appEl.classList.remove("drag");
  if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f) scanFile(f);
});

// Микрофон отпускаем сразу, как только запись больше не нужна.
export function stopAll() { if (isRecording()) stopRecording().catch(() => {}); }
