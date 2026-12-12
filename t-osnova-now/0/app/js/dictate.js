// ————————————————————————————————————————————————
// dictate.js — локальное распознавание речи: модель GigaAM (ONNX, ~225 МБ)
// работает прямо на компьютере, звук никуда не отправляется.
// Сеть нужна один раз — скачать модель; файл проверяется по SHA-256.
// Кэш модели лежит в IndexedDB (не шифруется: это не данные пользователя).
// ————————————————————————————————————————————————

import { warnOnce } from "./common.js";
import { IdbKV } from "./idb.js";
import { ensurePersistentStorage } from "./storage.js";

const ASR_REV = "322c3b29492673eb7d0b434bfa9dfb8653e34d02";
const GIGA_URL = `https://huggingface.co/istupakov/gigaam-v3-onnx/resolve/${ASR_REV}/v3_ctc.int8.onnx`;
const GIGA_SHA256 = "ceb61454e2e1a2dec5872cbac1de0fe0a4271d1148f6b26b5bda53ff30a12acd";
const GIGA_SIZE = 224721181;
const MB = 1024 * 1024;
const MODEL_MB = Math.round(GIGA_SIZE / MB);
const NOT_DOWNLOADED = "Модель диктовки не скачана — «Ещё» → «Диктовка»";

// Состояния: checking (ищем кэш) → absent | cached; downloading, loading → ready; error.
let state = "checking";
let loading = null; // общее обещание загрузки
const ui = { detail: "", backend: "", cached: false, received: 0, total: 0, progress: 0 };

const subs = new Set();
export function onAsrChange(fn) { subs.add(fn); return () => subs.delete(fn); }
export function asrState() { return { state, ...ui }; }

function setState(next, patch) {
  state = next;
  Object.assign(ui, patch);
  for (const fn of [...subs]) { try { fn(); } catch {} }
}

export function asrLabel() {
  switch (state) {
    case "checking": return "Проверяю кэш модели…";
    case "absent": return `Модель не скачана · ${MODEL_MB} МБ, один раз, с huggingface.co`;
    case "downloading": return "Скачиваю модель — единственное обращение к сети";
    case "loading": return "Готовлю модель к работе…";
    case "ready": return `Модель готова · распознавание локальное, звук не покидает компьютер · движок: ${ui.backend}`;
    case "error": return `Не удалось загрузить модель: ${ui.detail}`;
  }
  return "";
}

// ————— Воркер с сессией ONNX —————
let worker = null, reqId = 0;
const pending = new Map();
let onProgress = null;

function dropAll(why) {
  const err = new Error(why);
  for (const p of pending.values()) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  pending.clear();
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./asr.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = e => {
    const msg = e.data;
    if (msg.type === "progress") {
      if (onProgress) onProgress(msg.chunk, msg.total);
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.type === "error") p.reject(new Error(msg.message)); else p.resolve(msg);
  };
  const fail = why => {
    dropAll(why);
    worker = null;
  };
  worker.onerror = e => fail(`ошибка воркера: ${e.message || "неизвестная"}`);
  worker.onmessageerror = () => fail("воркер вернул нераспознанное сообщение");
  return worker;
}

function workerCall(msg, transfer) {
  return new Promise((resolve, reject) => {
    msg.id = ++reqId;
    const timer = setTimeout(() => {
      if (pending.has(msg.id)) {
        pending.delete(msg.id);
        reject(new Error("Превышено время ожидания"));
      }
    }, 10 * 60 * 1e3);
    pending.set(msg.id, { resolve, reject, timer });
    ensureWorker().postMessage(msg, transfer || []);
  });
}

// ————— Модель: кэш, скачивание, сессия —————
async function readCache() {
  try {
    return (await IdbKV.get(GIGA_URL)) || null;
  } catch (err) {
    warnOnce("asr-cache-read", "Не удалось прочитать кэш модели:", err);
    return null;
  }
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Скачивание с прогрессом; обрывается, если сеть молчит дольше минуты
// (таймер перезапускается с каждым полученным куском) или файл не совпал
// по контрольной сумме.
async function fetchWithProgress(url, expectedSha, approxTotal, onProgress) {
  const STALL_MS = 60 * 1e3;
  const controller = new AbortController();
  let stallTimer = 0;
  const kick = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => controller.abort(new DOMException("Скачивание прервано: сеть не отвечает", "TimeoutError")), STALL_MS);
  };
  kick();
  try {
    let resp;
    try {
      resp = await fetch(url, { mode: "cors", signal: controller.signal });
    } catch (err) {
      if (err && err.name === "TimeoutError") throw new Error("Скачивание прервано: сеть не отвечает");
      throw new Error(`не удалось скачать модель — проверьте сеть (${err.message || err})`);
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const total = Number(resp.headers.get("content-length") || approxTotal);
    let buf;
    if (!resp.body) {
      buf = await resp.arrayBuffer();
      onProgress(1, buf.byteLength, buf.byteLength);
    } else {
      const reader = resp.body.getReader();
      const parts = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          parts.push(value);
          received += value.byteLength;
          kick();
          onProgress(total ? received / total : 0, received, total || approxTotal);
        }
      }
      buf = await new Blob(parts).arrayBuffer();
    }
    const hex = await sha256Hex(buf);
    if (expectedSha && hex !== expectedSha) throw new Error("файл не прошёл проверку целостности");
    return buf;
  } finally {
    clearTimeout(stallTimer);
  }
}

async function loadModel(download) {
  let buf = null;
  if (await IdbKV.has(GIGA_URL)) {
    buf = await readCache();
    if (!buf) {
      // запись числится в кэше, а не читается: чтобы не спотыкаться о неё каждый раз
      try { await IdbKV.del(GIGA_URL); } catch {}
    }
  }
  ui.cached = !!buf;
  if (!buf) {
    if (!download) throw new Error(NOT_DOWNLOADED);
    // Модель большая: просим хранилище не вычищать кэш.
    if (!(await ensurePersistentStorage())) warnOnce("asr-persist", "Хранилище не помечено постоянным — кэш модели может быть вычищен");
    setState("downloading", { received: 0, total: MODEL_MB, progress: 0 });
    buf = await fetchWithProgress(GIGA_URL, GIGA_SHA256, GIGA_SIZE, (frac, rec, tot) => {
      setState("downloading", { received: Math.round(rec / MB), total: Math.round((tot || GIGA_SIZE) / MB), progress: frac });
    });
    try {
      await IdbKV.put(GIGA_URL, buf.slice(0));
      ui.cached = true;
    } catch (err) {
      warnOnce("asr-cache-put", "Кэш модели не сохранился:", err);
    }
  }
  setState("loading");
  const resp = await workerCall({ type: "init", model: buf }, [buf]);
  setState("ready", { backend: resp.backend });
  return true;
}

// Модель скачивается только по явной кнопке; вызов с download = false
// лишь поднимает уже скачанную. Все ждут одной и той же загрузки.
export function ensureModel(download) {
  if (state === "ready") return Promise.resolve(true);
  if (state === "absent" && !download) return Promise.reject(new Error(NOT_DOWNLOADED));
  if (!loading) {
    loading = loadModel(download).catch(err => {
      setState("error", { detail: err.message || String(err) });
      throw err;
    }).finally(() => { loading = null; });
  }
  return loading;
}

export async function deleteModel() {
  await IdbKV.del(GIGA_URL);
  if (worker) {
    worker.terminate();
    dropAll("модель удалена");
    worker = null;
  }
  setState("absent", { cached: false, backend: "" });
}

// ————— Распознавание: звук 16 кГц → текст —————
export function transcribe(audio, progress) {
  onProgress = progress || null;
  return workerCall({ type: "transcribe", audio }, [audio.buffer]).then(resp => resp.text);
}

// ————— Запись с микрофона —————
let stream = null, audioCtx = null, captureNode = null, srcNode = null;
let chunks = [], actualRate = 16e3;
let recording = false;

export function isRecording() { return recording; }

function level(data) {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

export async function startRecording(onLevel) {
  const release = () => {
    try { stream && stream.getTracks().forEach(t => t.stop()); } catch {}
    stream = null;
  };
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch {
    release();
    throw new Error("нет доступа к микрофону — разрешите запись для приложения");
  }
  chunks = [];
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16e3 });
    actualRate = audioCtx.sampleRate;
    srcNode = audioCtx.createMediaStreamSource(stream);
    // Выход беззвучный: графу нужен выход, иначе поток не идёт.
    const silent = audioCtx.createGain();
    silent.gain.value = 0;
    srcNode.connect(silent);
    const onChunk = data => {
      chunks.push(data);
      if (onLevel) onLevel(level(data));
    };
    try {
      await audioCtx.audioWorklet.addModule(new URL("./rec.worklet.js", import.meta.url));
      captureNode = new AudioWorkletNode(audioCtx, "rec-capture");
      captureNode.port.onmessage = e => onChunk(e.data);
      srcNode.connect(captureNode);
    } catch {
      // Запасной путь для среды без AudioWorklet.
      captureNode = audioCtx.createScriptProcessor(4096, 1, 1);
      captureNode.onaudioprocess = e => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
      srcNode.connect(captureNode);
      captureNode.connect(silent);
    }
    silent.connect(audioCtx.destination);
  } catch (err) {
    release();
    try { audioCtx && audioCtx.close(); } catch {}
    audioCtx = null;
    throw err;
  }
  recording = true;
}

function linearResample(data, from, to) {
  if (from === to) return data;
  const ratio = from / to;
  const outLen = Math.round(data.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, data.length - 1);
    const frac = pos - i0;
    out[i] = data[i0] * (1 - frac) + data[i1] * frac;
  }
  return out;
}

// Останавливает запись и отдаёт звук в 16 кГц либо null, если писать было нечего.
export async function stopRecording() {
  recording = false;
  try { captureNode && captureNode.disconnect(); srcNode && srcNode.disconnect(); } catch {}
  try { stream && stream.getTracks().forEach(t => t.stop()); } catch {}
  const rate = actualRate;
  const raw = chunks;
  chunks = [];
  try { audioCtx && audioCtx.close(); } catch {}
  audioCtx = null; captureNode = null; srcNode = null; stream = null;
  if (!raw.length) return null;
  const merged = new Float32Array(raw.reduce((s, c) => s + c.length, 0));
  let off = 0;
  for (const c of raw) {
    merged.set(c, off);
    off += c.length;
  }
  return linearResample(merged, rate, 16e3);
}

// Ищем модель в кэше, как только хранилище доступно (после ввода пароля).
// Сам буфер не читаем: он нужен только перед записью или распознаванием.
(async function init() {
  let cached = false;
  try { cached = await IdbKV.has(GIGA_URL); } catch {}
  ui.cached = cached;
  setState(cached ? "cached" : "absent");
})();
