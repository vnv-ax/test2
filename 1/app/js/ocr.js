// ocr.js — движок распознавания, как в старой версии: PaddleOCR (ONNX) в воркере,
// WebGPU, при недоступности — wasm. Языковые пакеты один раз скачиваются
// с Hugging Face (контрольная сумма проверяется) и лежат в локальном кэше —
// дальше сеть не нужна. Фото и PDF, страницы PDF рисует pdf.js.
// Сам движок ничего не знает о листах: статус и прогресс отдает колбэками.
import { warnOnce, lsGet, lsSet } from "./common.js";
import { IdbKV } from "./idb.js";
import { ensurePersistentStorage } from "./storage.js";

const OCR_REV = "3cbb26882389013ed863b66a78e52376b5ff0f0a";
const HF_BASE = `https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/${OCR_REV}`;
const MB = 1024 * 1024;

const CATALOG = {
  ru: [
    { kind: "detection", url: `${HF_BASE}/detection/PP-OCRv5_mobile_det_infer.onnx`, sha256: "d7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924", approxBytes: 4.5 * MB },
    { kind: "recognition", url: `${HF_BASE}/recognition/multi/cyrillic/v5/cyrillic_PP-OCRv5_mobile_rec_infer.onnx`, sha256: "0d91040605ef7bdca6868fad6cad1664840d031e9f6d40d54607df5b50fa280a", approxBytes: 7.7 * MB },
    { kind: "dictionary", url: `${HF_BASE}/recognition/multi/cyrillic/v5/ppocrv5_cyrillic_dict.txt`, sha256: "90822a96058eb83f8e637ace75f90cbd36c41253f9dbdfb88fcf5a2bdd50d669", approxBytes: .05 * MB }
  ],
  en: [
    { kind: "detection", url: `${HF_BASE}/detection/PP-OCRv5_mobile_det_infer.ort`, sha256: "30acfc4e21f2a23669d01a75aaeb92190f96874613108a0f7086bed264420abc", approxBytes: 4.7 * MB },
    { kind: "recognition", url: `${HF_BASE}/recognition/multi/en/v5/en_PP-OCRv5_mobile_rec_infer.ort`, sha256: "74ff9e508379375b5149a3c7764221fa9ba7680b7e2f2e458f26b7c7993a89b0", approxBytes: 7.6 * MB },
    { kind: "dictionary", url: `${HF_BASE}/recognition/multi/en/v5/ppocrv5_en_dict.txt`, sha256: "c60d46e9e01d500ed6388fe8681051eac9cf6692e0d57238315be171927a0a1b", approxBytes: .01 * MB }
  ],
  multi: [
    { kind: "detection", url: `${HF_BASE}/detection/ort/PP-OCRv6_tiny_det.ort`, sha256: "2816e82d26a09d6af722492f80f3059d458377c084eca88f34d84ddf9b385580", approxBytes: 1.8 * MB },
    { kind: "recognition", url: `${HF_BASE}/recognition/ort/PP-OCRv6_tiny_rec.ort`, sha256: "efc46adf1bde1e05b58748268abb0e71791bfa8616c435676bbca13d1ea47767", approxBytes: 4.3 * MB },
    { kind: "dictionary", url: `${HF_BASE}/recognition/ppocrv6_tiny_dict.txt`, sha256: "2f3717bbd530b681b6db3be35cc485e8a41a932b9558b833986bf0894eb21f2d", approxBytes: .04 * MB }
  ]
};
export const OCR_LANGS = { ru: "Русский", en: "Английский", multi: "Другой" };
const LANG_KEY = "t-ocr-lang";

export function ocrLang() {
  const v = lsGet(LANG_KEY);
  return CATALOG[v] ? v : "ru";
}
export function setOcrLang(v) { if (CATALOG[v]) lsSet(LANG_KEY, v); }

let worker = null, readyLang = null, lastBackend = "?";
let reqId = 0;
const pending = new Map();

function rejectAllPending(message) {
  for (const [, p] of pending) p.reject(new Error(message));
  pending.clear();
}
function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./ocr.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = e => {
    const msg = e.data;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.t);
    if (msg.type === "error") p.reject(new Error(msg.message)); else p.resolve(msg);
  };
  worker.onerror = e => {
    rejectAllPending(e.message || "Ошибка воркера распознавания");
    readyLang = null;
  };
  return worker;
}
function workerCall(msg, transfer, timeoutMs) {
  return new Promise((resolve, reject) => {
    msg.id = ++reqId;
    const t = setTimeout(() => {
      if (pending.has(msg.id)) { pending.delete(msg.id); reject(new Error("Превышено время ожидания — попробуйте ещё раз")); }
    }, timeoutMs || 5 * 60 * 1e3);
    pending.set(msg.id, { resolve, reject, t });
    try { ensureWorker().postMessage(msg, transfer || []); }
    catch (err) { clearTimeout(t); pending.delete(msg.id); reject(err); }
  });
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function fetchWithProgress(url, expectedSha, onBump) {
  let resp;
  try { resp = await fetch(url, { mode: "cors" }); }
  catch { throw new Error(`Не удалось загрузить языковой пакет: проверьте сеть`); }
  if (!resp.ok) throw new Error(`HTTP ${resp.status} — языковой пакет не отдался`);
  let buf;
  if (!resp.body) { buf = await resp.arrayBuffer(); onBump(buf.byteLength); }
  else {
    const reader = resp.body.getReader(), chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) { chunks.push(value); onBump(value.byteLength); }
    }
    buf = await new Blob(chunks).arrayBuffer();
  }
  const hex = await sha256Hex(buf);
  if (expectedSha && hex !== expectedSha) throw new Error("Языковой пакет не прошёл проверку целостности — скачивание прервано");
  return buf;
}

// download(frac, text) — прогресс пакета; status(text) — строки состояния.
async function loadLanguage(lang, { download, status } = {}) {
  const files = CATALOG[lang];
  const total = files.reduce((s, f) => s + f.approxBytes, 0);
  const fmtMB = n => `${(n / MB).toFixed(1)} МБ`;
  let received = 0, cachedAll = true;
  const buffers = {};
  const bump = n => {
    received += n;
    download && download(received / total, `Загрузка языкового пакета… ${fmtMB(received)} / ${fmtMB(total)}`);
  };
  for (const f of files) {
    let buf;
    try { buf = await IdbKV.get(f.url); } catch { buf = undefined; }
    if (buf) { buffers[f.kind] = buf; bump(buf.byteLength); continue; }
    cachedAll = false;
    await ensurePersistentStorage();
    buf = await fetchWithProgress(f.url, f.sha256, bump);
    try { await IdbKV.put(f.url, buf.slice(0)); }
    catch (err) { warnOnce("ocr-cache-put", "Кэш модели не сохранился (" + f.kind + "):", err); }
    buffers[f.kind] = buf;
  }
  if (!buffers.detection || !buffers.recognition || !buffers.dictionary) throw new Error("Неполный набор файлов модели");
  status && status(cachedAll ? "Пакет уже в кэше — запускаю движок…" : "Пакет скачан — запускаю движок…");
  download && download(1, "Инициализация движка…");
  const resp = await workerCall({
    type: "init", modelId: lang,
    detection: buffers.detection, recognition: buffers.recognition, dictionary: buffers.dictionary
  }, [buffers.detection, buffers.recognition, buffers.dictionary], 3.5 * 60 * 1e3);
  readyLang = lang;
  lastBackend = resp.backend || "wasm";
  return resp;
}

async function ensureEngine(lang, ui) {
  if (readyLang === lang) return;
  try { await loadLanguage(lang, ui); }
  catch (err) { readyLang = null; throw err; }
}

async function runOne(source) {
  const buf = await source.arrayBuffer();
  return workerCall({ type: "recognize", image: buf }, [buf]);
}

const isPdf = f => f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");

// В скрытом окне pdf.js может ждать кадр, который никогда не придёт: рисуем через таймер.
function withSteadyRaf() {
  let fired = false;
  requestAnimationFrame(() => { fired = true; });
  return new Promise(resolve => {
    setTimeout(() => {
      if (fired) return resolve(null);
      const orig = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16);
      resolve(() => { window.requestAnimationFrame = orig; });
    }, 300);
  });
}

async function renderPdfPages(file, status) {
  const pdfjs = await import("../lib/pdfjs/pdf.min.js");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("../lib/pdfjs/pdf.worker.min.js", import.meta.url).href;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  const unshim = await withSteadyRaf();
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      status && status(`Готовлю страницу ${n} из ${doc.numPages}…`);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2.2, Math.max(1.2, 1600 / Math.max(base.width, base.height)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      pages.push(canvas);
    }
  } finally { if (unshim) unshim(); }
  return pages;
}

// Распознать файл (картинка или PDF). Вернёт { text, pages, seconds, backend, lang }.
export async function ocrFile(file, ui = {}) {
  if (!file) throw new Error("Нет файла");
  if (isPdf(file) && file.size > 60 * MB) throw new Error("PDF слишком большой (до 60 МБ)");
  const lang = ocrLang();
  await ensureEngine(lang, ui);
  const parts = [];
  let elapsed = 0;
  if (isPdf(file)) {
    const canvases = await renderPdfPages(file, ui.status);
    for (let i = 0; i < canvases.length; i++) {
      ui.status && ui.status(`Распознаю страницу ${i + 1} из ${canvases.length}…`);
      const blob = await new Promise(res => canvases[i].toBlob(res, "image/png"));
      const r = await runOne(blob);
      elapsed += r.elapsedMs;
      if (r.text) parts.push(r.text);
    }
  } else {
    ui.status && ui.status("Распознаю текст…");
    const r = await runOne(file);
    elapsed += r.elapsedMs;
    if (r.text) parts.push(r.text);
  }
  return { text: parts.join("\n\n"), pages: parts.length, seconds: elapsed / 1e3, backend: lastBackend, lang };
}

export const ocrValid = f => isPdf(f) || /^image\//.test(f.type);

// Пакет уже в кэше?
export async function ocrCached(lang = ocrLang()) {
  try {
    for (const f of CATALOG[lang]) {
      if (!(await IdbKV.has(f.url))) return false;
    }
    return true;
  } catch { return false; }
}

// Скачать и приготовить пакет заранее (с прогрессом).
export async function ocrPrepare(ui) { await loadLanguage(ocrLang(), ui); }
