

import { RoomTransition } from "./room-transition.js";
import { notice } from "./tips.js";

const warned = new Set;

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

export function lsDel(key) {
  try {
    localStorage.removeItem(key);
  } catch (err) {
    warnOnce("ls:" + key, "localStorage не удалил (" + key + "):", err);
  }
}

export const toast = function(msg, ms = 2600) {
  notice(msg, typeof ms === "number" ? ms : 2600);
};

const POP_TRIGGERS = [ [ "opsBtn", "opsMenu" ], [ "crumbBoard", "shadeMenu" ], [ "statsPick", "statsPop" ] ];

function setPop(menu, open, fromBtnId) {
  menu.hidden = !open;
  if (menu.id === "opsMenu") menu.classList.toggle("pop-dock", open && fromBtnId === "dockPlus");
  const trigger = POP_TRIGGERS.find(([, m]) => m === menu.id);
  if (trigger) {
    const btn = document.getElementById(trigger[0]);
    if (btn) btn.setAttribute("aria-expanded", String(open));
  }
}

export function closePops() {
  POP_TRIGGERS.forEach(([, m]) => {
    const el = document.getElementById(m);
    if (el) el.hidden = true;
  });
}

POP_TRIGGERS.forEach(([btnId, menuId]) => {
  const btn = document.getElementById(btnId), menu = document.getElementById(menuId);
  if (!btn || !menu) return;
  btn.addEventListener("click", e => {
    e.stopPropagation();
    const willOpen = menu.hidden;
    closePops();
    setPop(menu, willOpen, btnId);
  });
});

document.addEventListener("click", e => {
  if (e.target.closest(".menu-wrap")) return;
  closePops();
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape") closePops();
});

const THEME_KEY = "cabinet-theme";

function applyTheme(t) {
  if (t === "dark") document.documentElement.setAttribute("data-theme", "dark"); else document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.colorScheme = t === "dark" ? "dark" : "light";
  reportThemeBg();
  window.dispatchEvent(new CustomEvent("themechange", {
    detail: t
  }));
}

// Сообщаем обёртке фоновый цвет — она красит окно им ещё до загрузки страницы.
function reportThemeBg() {
  try {
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(bg)) return;
    const wv = window.chrome && window.chrome.webview;
    if (wv) wv.postMessage({ cmd: "theme", bg: bg });
  } catch {}
}

function hslHex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = n => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(255 * c).toString(16).padStart(2, "0");
  };
  return "#" + f(0) + f(8) + f(4);
}

function shadeOf(theme, i) {
  if (i <= 0) return theme === "dark" ? {
    bg: ""
  } : {
    bg: ""
  };
  const t = (i - 1) / 26;
  const hue = t * 360;
  if (theme === "light") {
    const sat = .1 + .34 * t;
    const lit = .93 - .06 * t;
    return {
      bg: hslHex(hue, sat, lit)
    };
  }
  const sat = .08 + .3 * t;
  const lit = .04 + .08 * t;
  return {
    bg: hslHex(hue, sat, lit)
  };
}

const SHADE_KEY = "cabinet-shade-";
const SHADE_COUNT = 28;

function applyShade(theme, i) {
  const root = document.documentElement;
  if (i < 0) {
    root.style.removeProperty("--bg");
    lsDel(SHADE_KEY + theme);
    return;
  }
  const {bg: bg} = shadeOf(theme, i);
  root.style.setProperty("--bg", bg);
  lsSet(SHADE_KEY + theme, String(i));
  reportThemeBg();
}

function currentShade(theme) {
  const v = lsGet(SHADE_KEY + theme);
  if (v === null) return theme === "dark" ? 10 : -1;
  return Math.min(SHADE_COUNT - 1, Math.max(-1, parseInt(v, 10) || 0));
}

function shadeRow(theme) {
  let html = '<div class="shade-row">';
  for (let i = 0; i < SHADE_COUNT; i++) {

    html += `<button type="button" class="swatch ${theme}" data-i="${i}" data-tip="${theme === "dark" ? "Тёмный" : "Светлый"} оттенок ${i === 0 ? "· как в доме" : i}"></button>`;
  }
  return html + "</div>";
}

function swatchColor(theme, i) {
  const col = shadeOf(theme, i);
  return col.bg || (theme === "dark" ? "#171410" : "#EAE3D4");
}

function buildShadeGrid() {
  for (const gridId of ["shadeGrid"]) {
    const grid = document.getElementById(gridId);
    if (!grid) continue;
    grid.innerHTML = shadeRow("light") + '<div class="shade-sep"></div>' + shadeRow("dark");
    grid.querySelectorAll(".swatch").forEach(b => {
      const theme = b.classList.contains("dark") ? "dark" : "light";
      b.style.background = swatchColor(theme, Number(b.dataset.i));
      b.addEventListener("click", () => {
        const theme = b.classList.contains("dark") ? "dark" : "light";
        const i = Number(b.dataset.i);
        lsSet(THEME_KEY, theme);
        const set = () => {
          applyTheme(theme);
          applyShade(theme, i);
        };
        if (document.startViewTransition) document.startViewTransition(set); else set();
      });
    });
  }
}
requestAnimationFrame(() => requestAnimationFrame(reportThemeBg));
const ROOMS = [ "office", "scan" ];
const ROOM_TITLES = {
  office: "Лист",
  scan: "Документы"
};
const app = document.querySelector(".app");
const sections = document.querySelectorAll("[data-section]");
let currentRoom = null;

function applyRoom(name) {
  sections.forEach(s => {
    s.hidden = s.id !== name;
  });
  app.dataset.room = name;
  const opsBtn = document.getElementById("opsBtn");
  if (opsBtn) opsBtn.disabled = name === "scan";
  document.querySelectorAll(".door[data-tab]").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  document.title = name === "scan" ? "Документы — Тихий редактор" : "Тихий редактор";
  try {
    sessionStorage.setItem("cabinet-room", name);
  } catch {}
  currentRoom = name;
  app.classList.remove("side-open");
  const backdrop = document.getElementById("sbBackdrop");
  if (backdrop) backdrop.hidden = true;
  window.dispatchEvent(new CustomEvent("roomchange", { detail: { room: name } }));
  setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
}

export function showTab(name) {
  if (!ROOMS.includes(name)) name = "office";
  const apply = () => applyRoom(name);

  if (currentRoom !== null && currentRoom !== name) {
    RoomTransition.run(apply);
  } else {
    apply();
  }
}

document.querySelectorAll(".door[data-tab]").forEach(b => {
  b.addEventListener("click", () => showTab(b.dataset.tab));
});

buildShadeGrid();

export function roomName() {
  return currentRoom;
}

function fromSession() {
  let name = "office";
  try {
    name = sessionStorage.getItem("cabinet-room") || "office";
  } catch {}
  showTab(name);
}

fromSession();

const btnSidebar = document.getElementById("btnSidebar");
const backdrop = document.getElementById("sbBackdrop");
const SIDE_KEY = "cabinet-side";

function applySide(collapsed) {
  app.classList.toggle("side-hidden", collapsed);
  lsSet(SIDE_KEY, collapsed ? "hidden" : "shown");
}

(function initSide() {
  // тихий старт: панель скрыта, пока вы её не позовёте
  const stored = lsGet(SIDE_KEY);
  applySide(stored === "shown" ? false : true);
})();

btnSidebar.addEventListener("click", () => {
  if (window.matchMedia("(max-width: 880px)").matches) {
    const open = app.classList.toggle("side-open");
    if (backdrop) backdrop.hidden = !open;
  } else {
    applySide(!app.classList.contains("side-hidden"));
  }
});

backdrop && backdrop.addEventListener("click", () => {
  app.classList.remove("side-open");
  backdrop.hidden = true;
});

const SLIP_KEY = "cabinet-slip";
const pins = [ ...document.querySelectorAll(".pin[data-slip]") ];

function slipEl(name) {
  return document.getElementById("slip-" + name);
}

function setSlip(name) {
  pins.forEach(p => p.classList.toggle("on", p.dataset.slip === name));
  pins.forEach(p => p.setAttribute("aria-selected", String(p.dataset.slip === name)));
  [ "info", "plan", "voice", "boxes" ].forEach(n => {
    const el = slipEl(n);
    if (el) el.hidden = n !== name;
  });
  app.classList.toggle("margin-open", !!name);
  if (name) lsSet(SLIP_KEY, name); else lsDel(SLIP_KEY);
  setTimeout(() => window.dispatchEvent(new Event("resize")), 330);
}

pins.forEach(p => {
  p.addEventListener("click", () => {
    const name = app.classList.contains("margin-open") && p.classList.contains("on") ? null : p.dataset.slip;
    setSlip(name);
  });
});

(function initSlip() {
  const v = lsGet(SLIP_KEY);
  setSlip(v && slipEl(v) ? v : null);
})();

(function initClock() {
  const timeEl = document.getElementById("clockTime");
  const wdEl = document.getElementById("clockWd");
  const dtEl = document.getElementById("clockDt");
  if (!timeEl) return;
  function tick() {
    const d = new Date;
    const time = d.toLocaleTimeString("ru", {
      hour: "2-digit",
      minute: "2-digit"
    });
    const wd = d.toLocaleDateString("ru", {
      weekday: "short"
    }).toUpperCase().replace(".", "");
    const date = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    timeEl.textContent = time;
    wdEl.textContent = wd;
    dtEl.textContent = date;
  }

  let timer = null;
  function start() {
    if (timer) return;
    tick();
    timer = setInterval(tick, 5e3);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
  }
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
  if (!document.hidden) start();
})();

export function updateFading(el) {
  if (!el) return;
  const can = el.scrollHeight > el.clientHeight + 4;
  el.classList.toggle("fading", can);
}

document.querySelectorAll("textarea.note-area").forEach(el => {
  el.addEventListener("input", () => updateFading(el), {
    passive: true
  });
  el.addEventListener("scroll", () => updateFading(el), {
    passive: true
  });
  updateFading(el);
});

export function downloadText(text, filename) {
  const blob = new Blob([ text ], {
    type: "text/plain;charset=utf-8"
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
}

export function adoptTitles(root) {
  const tipEl = document.querySelector(".tip");
  (root || document).querySelectorAll("[title]").forEach(el => {
    if (el === tipEl) return;
    if (el.dataset.tip) return;
    el.dataset.tip = el.getAttribute("title");
    el.removeAttribute("title");
  });
}

// — Масштаб интерфейса: 70–130% шагом 5, кнопка в углу плинтуса —
const ZOOM_KEY = "ui-zoom";
let zoomPct = Math.min(130, Math.max(70, parseInt(lsGet(ZOOM_KEY) || "100", 10) || 100));
function applyZoom() {
  document.documentElement.style.zoom = zoomPct + "%";
  const b = document.getElementById("zoomBtn");
  if (b) b.textContent = zoomPct + "%";
  // при zoom событие resize не приходит само — слои с волнами и пометками
  // пересчитываются по координатам, дёргаем перерасчёт вручную
  requestAnimationFrame(() => {
    window.dispatchEvent(new Event("resize"));
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  });
}
applyZoom();
(function initZoom() {
  const btn = document.getElementById("zoomBtn"), pop = document.getElementById("zoomPop");
  if (!btn || !pop) return;
  btn.addEventListener("click", e => {
    e.stopPropagation();
    closePops();
    pop.hidden = !pop.hidden;
  });
  pop.addEventListener("click", e => {
    const b = e.target.closest("[data-zoom]");
    if (!b) return;
    zoomPct = Math.min(130, Math.max(70, zoomPct + (b.dataset.zoom === "+" ? 5 : -5)));
    lsSet(ZOOM_KEY, String(zoomPct));
    applyZoom();
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".zoom-wrap")) pop.hidden = true;
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") pop.hidden = true;
  });
})();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

if (document.readyState === "loading") {

  document.addEventListener("DOMContentLoaded", () => adoptTitles());
} else {
  adoptTitles();
}

// — Замок-экран: пароль создаёт ключ шифрования (IDB + drawer) и не хранится —
(function initLock() {
  const lock = document.getElementById("lock");
  const greet = document.getElementById("lockGreet");
  const note = document.getElementById("lockNote");
  const pass = document.getElementById("lockPass");
  const pwBox = document.getElementById("lockPw");
  if (!lock || !pass) return;

  const h = new Date().getHours() + new Date().getMinutes() / 60;
  greet.textContent = h >= 4 && h < 11.5 ? "Доброе утро!" : h >= 11.5 && h < 17.5 ? "Добрый день!" : h >= 17.5 && h < 23 ? "Добрый вечер!" : "Доброй ночи!";

  const ITER = 310000;
  const hex = bytes => [ ...bytes ].map(b => b.toString(16).padStart(2, "0")).join("");
  const b64 = bytes => btoa(String.fromCharCode(...bytes));

  function deriveBits(pw, saltB64) {
    const salt = Uint8Array.from(atob(saltB64), c => c.charCodeAt(0));
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"])
      .then(k => crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITER }, k, 256));
  }

  let mode = "wait"; // wait | create1 | showpw | welcome | unlock
  let meta = null;
  let wrong = 0;

  const red = () => {
    pass.classList.add("err");
    pass.value = "";
  };
  pass.addEventListener("input", () => pass.classList.remove("err"));

  function ready(m) {
    mode = m;
    if (m === "create1") note.textContent = "Создайте уникальный пароль:";
    else if (m === "unlock") note.textContent = "";
    pass.disabled = false;
    pass.focus();
  }

  async function setupCrypto(keyHex, m) {
    try { window.TetrSite.SetKey(JSON.stringify(m), keyHex); } catch (err) { console.warn("[t] ключ не передан обёртке:", err); }
    try {
      const { setIdbCrypto } = await import("./idb.js");
      setIdbCrypto(keyHex);
    } catch (err) { console.warn("[t] шифрование хранилища не включено:", err); }
  }

  function unlockApp() {
    lock.hidden = true;
    window.dispatchEvent(new Event("unlocked"));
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
        const key = new Uint8Array(await deriveBits(pw, meta.salt));
        const ver = b64(new Uint8Array(await deriveBits(pw, meta.verifierSalt)));
        if (ver !== meta.verifier) {
          wrong++;
          if (wrong >= 10) greet.textContent = "Забыл пароль? Его восстановить невозможно. Чтобы начать с чистого листа, удали папку \\data";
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
      lock.hidden = true;
      import("./idb.js").then(m => m.setIdbCrypto(null)).catch(() => {});
      window.dispatchEvent(new Event("unlocked"));
      return;
    }
    wv.addEventListener("message", function onMsg(e) {
      if (e.data && e.data.cmd === "tetr") {
        wv.removeEventListener("message", onMsg);
        cb();
      }
    });
  }

  waitBridge(() => {
    try { meta = JSON.parse(window.TetrSite.GetKeyMeta() || "null"); } catch { meta = null; }
    ready(meta ? "unlock" : "create1");
  });
})();

