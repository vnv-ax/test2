// ————————————————————————————————————————————————
// sw.js — уборочный сервис-воркер.
// ГЛАВНАЯ ЗАДАЧА: уничтожить кэш всех прошлых версий (t-*),
// чтобы после обновления приложения никто не застрял на старом
// интерфейсе. Кэширования сети больше нет вообще: источник
// правды — файлы на диске. Воркер живёт один цикл и умирает.
// ————————————————————————————————————————————————

const KILL_PREFIXES = ["t-", "cabinet-", "tetr-"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => KILL_PREFIXES.some(p => k.startsWith(p))).map(k => caches.delete(k)));
    } catch {}
    // не ждём и не держим кэш — сразу активируемся
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => KILL_PREFIXES.some(p => k.startsWith(p))).map(k => caches.delete(k)));
    } catch {}
    // забираем все окна, чтобы старые воркеры не остались висеть
    await self.clients.claim();
    // перезагружаем открытые окна: старая страница должна уйти
    try {
      const wins = await self.clients.matchAll({ type: "window" });
      for (const w of wins) w.navigate(w.url).catch(() => {});
    } catch {}
  })());
});

// сеть — всегда в работу; кэш не читаем и не пишем
self.addEventListener("fetch", () => {});
