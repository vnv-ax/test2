// Настройки листа. Из хранилища их читает один раз theme-init.js (до первой
// отрисовки, без вспышки чужой темы) и передаёт сюда; здесь настройки только
// применяются, меняются и записываются.

import { lsSet, reportThemeBg } from "./common.js";

const KEY = "cabinet-settings", ZOOM_KEY = "ui-zoom";
const THEMES = ["light", "dark", "lamp"];
const DEFAULTS = { spell: true, typo: true, voiceCmd: true, a4: false, theme: "light", zoom: 100 };

const state = { ...DEFAULTS, ...(window.__tetrSettings || {}) };

const subs = new Set();

export function getSetting(name) { return state[name] !== false; }
export function getTheme() { return THEMES.includes(state.theme) ? state.theme : "light"; }

export function getZoom() { return state.zoom; }

// Масштаб — через размер корневого шрифта (всё в rem): 70…130 %.
export function setZoom(percent) {
  const zoom = Math.min(130, Math.max(70, Math.round(percent)));
  if (zoom === state.zoom) return;
  state.zoom = zoom;
  lsSet(ZOOM_KEY, String(zoom));
  document.documentElement.style.fontSize = (16 * zoom / 100) + "px";
  for (const fn of [...subs]) { try { fn("zoom", zoom); } catch {} }
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
}

export function setSetting(name, value) {
  if (!(name in DEFAULTS) || typeof value !== "boolean") return false;
  if (state[name] === value) return true;
  state[name] = value;
  lsSet(KEY, JSON.stringify(state));
  for (const fn of [...subs]) { try { fn(name, value); } catch (err) { console.warn("[t] настройка:", err); } }
  return true;
}

export function applyTheme(mode) {
  if (!THEMES.includes(mode)) return false;
  state.theme = mode;
  lsSet(KEY, JSON.stringify(state));
  const html = document.documentElement;
  html.setAttribute("data-theme", mode);
  for (const fn of [...subs]) { try { fn("theme", mode); } catch {} }
  reportThemeBg();
  return true;
}

export function onSettingChange(fn) { subs.add(fn); return () => subs.delete(fn); }

// применяем тему сразу при загрузке модуля
(function () {
  document.documentElement.setAttribute("data-theme", getTheme());
})();
