// Тема и масштаб применяются до первой отрисовки: экран загрузки и приветствие
// сразу окрашены в выбранную тему, без вспышки другого фона.
//
// Здесь настройки читаются из хранилища единственный раз — и отдаются модулю
// settings.js через window.__tetrSettings. Больше их никто не разбирает.
(function () {
  var settings = { spell: true, typo: true, voiceCmd: true, a4: false, theme: "light", zoom: 100 };
  try {
    var saved = JSON.parse(localStorage.getItem("cabinet-settings") || "null");
    if (saved && typeof saved === "object") {
      ["spell", "typo", "voiceCmd", "a4"].forEach(function (k) { if (typeof saved[k] === "boolean") settings[k] = saved[k]; });
      if (["light", "dark", "lamp"].includes(saved.theme)) settings.theme = saved.theme;
    }
    var zoom = parseInt(localStorage.getItem("ui-zoom") || "100", 10);
    if (zoom >= 70 && zoom <= 130) settings.zoom = zoom;
  } catch (e) {}
  window.__tetrSettings = settings;
  var html = document.documentElement;
  html.setAttribute("data-theme", settings.theme);
  if (settings.zoom !== 100) html.style.fontSize = (16 * settings.zoom / 100) + "px";
})();
