// — Экран загрузки —
// Ждём только то, что нужно экрану пароля: шрифты + лента + замок.
// Словарь (spell) и прочее — догружаются в фоне, не блокируют вход.
// Экран загрузки окрашен в выбранную тему и мягко растворяется, когда всё готово.

// Ошибки страницы уходят в журнал приложения (userdata_keep\data\log.txt):
// из окна их не видно, а без них неисправность не найти.
window.__tetrLog = function (msg) {
  try {
    if (window.chrome && chrome.webview) chrome.webview.postMessage({ cmd: "log", msg: String(msg).slice(0, 2000) });
  } catch (e) {}
};
window.addEventListener("error", function (e) {
  window.__tetrLog("js: " + (e.message || "error") + " @ " + (e.filename || "") + ":" + (e.lineno || 0) + " " + (e.error && e.error.stack ? e.error.stack : ""));
});
window.addEventListener("unhandledrejection", function (e) {
  window.__tetrLog("js async: " + (e.reason && (e.reason.stack || e.message) || e.reason));
});
// Жизнь страницы, когда окно свёрнуто долго. По журналу видно, замерзала ли
// страница и проснулась ли она — иначе зависание после свёртывания не поймать.
document.addEventListener("visibilitychange", function () {
  window.__tetrLog("page: " + (document.hidden ? "hidden" : "shown"));
});
document.addEventListener("freeze", function () { window.__tetrLog("page: frozen"); });
document.addEventListener("resume", function () { window.__tetrLog("page: resumed"); });
window.__tetrLog("boot: scripts start");

(function () {
  "use strict";

  var boot = document.getElementById("boot");
  var html = document.documentElement;
  var app = document.getElementById("app");
  var lock = document.getElementById("lock");

  if (!boot) {
    html.classList.remove("booting");
    return;
  }

  var START = window.performance && performance.now ? performance.now() : Date.now();

  var now = function () {
    return window.performance && performance.now ? performance.now() : Date.now();
  };

  // До пароля прогревается всё, что не требует ключа: шрифты, лента, замок,
  // оба листа, их слои, анимации. Только текст лежит шифром и ждёт пароля.
  // Спинер уходит, когда всё это готово.
  var ORDER = ["fonts", "ui", "lock"];
  var ready = Object.create(null);
  var finished = false;
  var exiting = false;

  try {
    if (app) app.inert = true;
    if (lock) lock.inert = true;
  } catch (e) {}

  function allReady() {
    for (var i = 0; i < ORDER.length; i++) {
      if (!ready[ORDER[i]]) return false;
    }
    return true;
  }

  function mark(key) {
    if (finished || ready[key] || ORDER.indexOf(key) < 0) return;
    ready[key] = true;
    if (allReady()) finish();
  }

  function finish() {
    if (finished) return;
    finished = true;
    // Всё, что не требует пароля, должно быть готово до снятия спинера.
    var waited = 0;
    var warm = function () {
      if (window.__tetrWarmRun) {
        try {
          Promise.resolve(window.__tetrWarmRun()).catch(function (e) {
            window.__tetrLog("boot: warm: " + (e && e.message || e));
          }).then(done);
          return;
        } catch (e) { /* ниже — страховка */ }
      }
      if (waited > 4000) { done(); return; }
      waited += 100;
      setTimeout(warm, 100);
    };
    var done = function () {
      window.__tetrLog("boot: ready in " + Math.round(now() - START) + " ms");
      exit();
    };
    warm();
  }

  // — Открытие замка плашками —
  // Плашки съезжаются сразу при запуске (CSS). Здесь только снимаем отъезд
  // с паузы классом .open — и всегда: даже если что-то зависло, экран
  // раскроется по дедлайну ниже.
  var COVER_MS = 650;   // экран загрузки показывается не меньше этого
  var EXIT_TOTAL_MS = 1100; // мягкое растворение с блюром

  function openPanels() {
    // Всё раскрытие — одним моментом: снятие паузы с анимаций замка и старт
    // разъезда плашек. Приветствие проявляется строго вместе с плашками.
    html.classList.remove("booting");
    // Само приложение остаётся недоступным до ввода пароля (common.js, событие unlocked):
    // иначе Tab уводит курсор в невидимый интерфейс.
    try {
      if (lock) lock.inert = false;
    } catch (e) {}
    var pass = lock && lock.querySelector(".lock-pass");
    if (pass && window.__tetrLockReady === true && !pass.disabled) {
      
      setTimeout(function () {
        try { pass.focus(); } catch (e) {}
      }, 60);
    }
    if (!boot.classList) {
      if (boot.parentNode) boot.parentNode.removeChild(boot);
      return;
    }
    boot.classList.add("open");
    setTimeout(function () {
      if (boot.parentNode) boot.parentNode.removeChild(boot);
    }, EXIT_TOTAL_MS);
  }

  function exit() {
    if (exiting) return;
    exiting = true;

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        boot.setAttribute("aria-hidden", "true");
        window.__tetrRevealed = true;
        window.dispatchEvent(new Event("tetr:revealed"));

        // Замок готов: раскрываем, как только плашки точно закрыли экран
        var left = COVER_MS - (now() - START);
        if (left > 0) setTimeout(openPanels, left);
        else openPanels();
      });
    });
  }

  window.TetrBoot = { mark: mark };

  // Шрифты — быстрый старт, фоллбек 3 сек
  (function fonts() {
    var faces = [
      ['400 1rem "Yeseva One"', "Аа Aa Ѣ ā ★"],
      ['400 1rem "Literata"', "Аа Aa Ѣ ā"],
      ['italic 400 1rem "Literata"', "Аа Aa Ѣ ā"],
      ['500 1rem "Golos Text"', "Аа Aa Ѣ ā"],
      ['650 1rem "Literata"', "Аа Aa Ѣ ā"]
    ];
    var done = false;
    function markFonts() {
      if (done) return;
      done = true;
      mark("fonts");
    }
    if (!document.fonts || !document.fonts.load) {
      markFonts();
      return;
    }
    Promise.all(faces.map(function (f) {
      return document.fonts.load(f[0], f[1]).catch(function () {});
    })).then(function () {
      return document.fonts.ready;
    }).then(markFonts).catch(markFonts);
    setTimeout(markFonts, 3000);
  })();

  // Хард-дедлайн — если что-то зависло, впускаем
  setTimeout(function () {
    if (!finished) finish();
  }, 12000);

  // Флаги, установленные до boot.js
  var FLAGS = {
    editor: "__tetrEditorReady",
    ui: "__tetrUiReady",
    lock: "__tetrLockReady"
  };
  for (var key in FLAGS) {
    if (window[FLAGS[key]] === true) mark(key);
  }
})();
