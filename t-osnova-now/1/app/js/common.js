// Общая обвязка: хранилище настроек, уведомления, мост цвета окна,
// сервис-воркер и замок (пароль создаёт ключ шифрования и не хранится).

import { notice } from "./tips.js";

const warned = new Set;

window.__commonModuleLoaded = true;
console.log("[t] common.js loaded");

export function warnOnce(key, ...args) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn("[t]", ...args);
}

export function lsGet(key) {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    warnOnce("ls:" + key, "localStorage недоступен (" + key + "):", err);
    return null;
  }
}

export function lsSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    warnOnce("ls:" + key, "localStorage не сохранил (" + key + "):", err);
    return false;
  }
}

export const toast = function(msg, ms = 2600) {
  notice(msg, typeof ms === "number" ? ms : 2600);
};

// Сообщаем обёртке фоновый цвет — она красит окно им ещё до загрузки страницы.
export function reportThemeBg() {
  try {
    // --bg содержит градиент; оболочке нужен сплошной цвет нижнего слоя.
    const style = getComputedStyle(document.documentElement);
    const bg = (style.getPropertyValue("--bg-lo") || style.getPropertyValue("--bg-hi")).trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(bg)) return;
    const meta = document.querySelector('meta[name="theme-color"]:not([media])');
    if (meta) meta.content = bg;
    const wv = window.chrome && window.chrome.webview;
    if (wv) wv.postMessage({ cmd: "theme", bg: bg });
  } catch {}
}

window.reportThemeBg = reportThemeBg;
requestAnimationFrame(() => requestAnimationFrame(reportThemeBg));
reportThemeBg();

// Сервис-воркер больше не регистрируем: источник правды — файлы на диске.
// sw.js остаётся только для зачистки кэша прошлых версий, если он уже стоит:
// одноразовая регистрация-уборка (installs → wipes caches → claims → page reloads once more,
// затем не перерегистрируется и умирает).
(async () => {
  try {
    if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) return;
    const regs = await navigator.serviceWorker.getRegistrations();
    if (!regs.length) return; // свежая установка — кэшить нечего
    // уже стоит воркер? он сам всё почистит и перезагрузит; не регистрируем новый
  } catch {}
})();

// — Замок: пароль создаёт ключ шифрования (IDB + drawer) и не хранится —
(function initLock() {
  const lock = document.getElementById("lock");
  const greet = document.getElementById("lockGreet");
  const note = document.getElementById("lockNote");
  const pass = document.getElementById("lockPass");
  const pwBox = document.getElementById("lockPw");

  // Разблокировка снимает невидимость и возвращает лист в работу
  const appEl = document.getElementById("app");
  window.addEventListener("unlocked", () => {
    document.documentElement.classList.remove("locked");
    if (appEl) appEl.inert = false;
  });

  function markLockReady() {
    window.__tetrLockReady = true;
    if (window.TetrBoot) window.TetrBoot.mark("lock");
  }

  if (!lock || !pass) {
    markLockReady();
    return;
  }

  const h = new Date().getHours() + new Date().getMinutes() / 60;
  // Два слова — отдельными кусками, чтобы проявлялись по очереди (CSS: .w1, .w2)
  const words = (h >= 4 && h < 11.5 ? "Доброе утро!" : h >= 11.5 && h < 17.5 ? "Добрый день!" : h >= 17.5 && h < 23 ? "Добрый вечер!" : "Доброй ночи!").split(" ");
  greet.innerHTML = `<span class="w1">${words[0]}</span> <span class="w2">${words[1]}</span>`;

  const ITER = 310000;
  const hex = bytes => [ ...bytes ].map(b => b.toString(16).padStart(2, "0")).join("");
  const b64 = bytes => btoa(String.fromCharCode(...bytes));

  function deriveBits(pw, saltB64, iterations = ITER) {
    const salt = Uint8Array.from(atob(saltB64), c => c.charCodeAt(0));
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"])
      .then(k => crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, k, 256));
  }

  let mode = "wait"; // wait | create1 | showpw | welcome | unlock
  let meta = null;
  let wrong = 0;

  const red = () => {
    pass.classList.remove("err");
    void pass.offsetWidth;
    pass.classList.add("err");
    pass.value = "";
    if (mode === "unlock") { note.textContent = "Неверный пароль"; note.classList.add("bad"); }
  };
  pass.addEventListener("input", () => {
    pass.classList.remove("err");
    if (note.classList.contains("bad")) { note.classList.remove("bad"); note.textContent = ""; }
  });
  // поле невидимое — любой клик по экрану возвращает в него курсор
  lock.addEventListener("pointerdown", () => {
    if ((mode === "unlock" || mode === "create1") && !pass.disabled) setTimeout(() => pass.focus(), 0);
  });

  function ready(m) {
    mode = m;
    // Приветствие ставим здесь тоже — на случай если модуль загрузился,
    // но DOM-элемент приветствия ещё не был готов или был заменён.
    const h = new Date().getHours() + new Date().getMinutes() / 60;
    const words = (h >= 4 && h < 11.5 ? "Доброе утро!" : h >= 11.5 && h < 17.5 ? "Добрый день!" : h >= 17.5 && h < 23 ? "Добрый вечер!" : "Доброй ночи!").split(" ");
    const greetEl = document.getElementById("lockGreet");
    if (greetEl) greetEl.innerHTML = `<span class="w1">${words[0]}</span> <span class="w2">${words[1]}</span>`;
    if (m === "create1") note.textContent = "Создайте уникальный пароль:";
    else if (m === "unlock") note.textContent = "";
    pass.disabled = false;
    pass.focus();
    markLockReady();
  }

  async function setupCrypto(keyHex, m) {
    if (window.TetrSite?.IsShell) {
      const result = window.TetrSite.SetKey(JSON.stringify(m), keyHex);
      let parsed = null;
      try { parsed = JSON.parse(result); } catch {}
      if (parsed?.ok === false) throw new Error(parsed.reason || "Не удалось сохранить ключ");
    }
    const { setIdbCrypto } = await import("./idb.js");
    await setIdbCrypto(keyHex);
  }

  function unlockApp() {
    lock.classList.add("gone");
    window.dispatchEvent(new Event("unlocked"));
    setTimeout(() => lock.remove(), 1100);
  }

  // Первый запуск: пароль вводится один раз; затем показ с напоминанием
  // записать и приветствие — дальше по клику, без лишних надписей.
  lock.addEventListener("click", () => {
    if (mode === "showpw") {
      mode = "welcome";
      note.textContent = "Добро пожаловать. Здесь вы можете работать с текстом.";
      pwBox.hidden = true;
      greet.hidden = true;
      return;
    }
    if (mode === "welcome") unlockApp();
  });

  pass.addEventListener("keydown", async e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const pw = pass.value;
    if (!pw || pass.disabled) return;
    pass.disabled = true;
    try {
      if (mode === "create1") {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const vsalt = crypto.getRandomValues(new Uint8Array(16));
        const [key, ver] = await Promise.all([ deriveBits(pw, b64(salt)), deriveBits(pw, b64(vsalt)) ]);
        meta = { v: 1, iter: ITER, salt: b64(salt), verifierSalt: b64(vsalt), verifier: b64(new Uint8Array(ver)) };
        await setupCrypto(hex(new Uint8Array(key)), meta);
        mode = "showpw";
        note.textContent = "Пароль восстановить невозможно.\nЗапишите или сфоткайте пароль:";
        pwBox.textContent = pw;
        pwBox.hidden = false;
        greet.hidden = true;
        pass.value = "";
        pass.style.display = "none";
        return;
      }
      if (mode === "unlock") {
        const iterations = Number.isInteger(meta.iter) && meta.iter > 0 ? meta.iter : ITER;
        const key = new Uint8Array(await deriveBits(pw, meta.salt, iterations));
        const ver = b64(new Uint8Array(await deriveBits(pw, meta.verifierSalt, iterations)));
        if (ver !== meta.verifier) {
          wrong++;
          if (wrong >= 10) greet.textContent = "Забыл пароль? Его восстановить невозможно. Чтобы начать с чистого листа, удали папку userdata_keep\\\data";
          red();
          pass.disabled = false;
          pass.focus();
          return;
        }
        await setupCrypto(hex(key), meta);
        unlockApp();
      }
    } catch (err) {
      console.warn("[t] замок:", err);
      red();
      pass.disabled = false;
      pass.focus();
    }
  });

  // В приложении ждём мост; в браузере (без обёртки) замок не нужен.
  function waitBridge(cb) {
    if (window.TetrSite && window.TetrSite.IsShell) return cb();
    const wv = window.chrome && window.chrome.webview;
    if (!wv) {
      lock.remove();
      import("./idb.js").then(m => m.setIdbCrypto(null)).catch(() => {});
      markLockReady();
      window.dispatchEvent(new Event("unlocked"));
      return;
    }
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      clearInterval(poll);
      note.classList.remove("bad");
      note.textContent = "";
      cb();
    };
    wv.addEventListener("message", function onMsg(e) {
      if (e.data && e.data.cmd === "tetr") {
        wv.removeEventListener("message", onMsg);
        once();
      }
    });
    // Обёртка может не успеть прислать «tetr»: ждём, сколько нужно, — без
    // моста поле пароля так и осталось бы выключенным навсегда. Спустя
    // несколько секунд честно говорим, что дело не в человеке.
    let tries = 0;
    const poll = setInterval(() => {
      tries++;
      if (window.TetrSite && window.TetrSite.IsShell) { once(); return; }
      if (tries === 12) note.textContent = "Часть приложения ещё не готова — секунду…";
    }, 500);
  }

  waitBridge(() => {
    try { meta = JSON.parse(window.TetrSite.GetKeyMeta() || "null"); } catch { meta = null; }
    ready(meta ? "unlock" : "create1");
  });
})();
