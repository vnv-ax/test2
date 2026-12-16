// Погода: aviationweather.gov отдаёт данные без CORS, поэтому запросы METAR/TAF
// идут через Jina Reader (публичный CORS-прокси). Геокодинг идёт напрямую.
// Если свой прокси не нужен — оставьте пустую строку.
window.WW_PROXY = '';

(function () {
  const AWC = /^https:\/\/aviationweather\.gov\/api\/data\/(metar|taf)\?/;
  const READER = 'https://r.jina.ai/';
  const nativeFetch = window.fetch.bind(window);

  // Jina добавляет к телу служебный заголовок "Title/URL Source/Markdown Content".
  function stripReaderHeader(text) {
    const s = String(text).trim();
    const i = s.search(/[\[{]/);
    return i > 0 ? s.slice(i) : s;
  }

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    if (!url || !AWC.test(url)) return nativeFetch(input, init);
    try {
      const res = await nativeFetch(READER + url, init);
      if (!res.ok) throw new Error('reader HTTP ' + res.status);
      const body = stripReaderHeader(await res.text());
      JSON.parse(body); // проверим, что это действительно JSON
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
    } catch (e) {
      // если прокси недоступен — пробуем напрямую (на случай включённого CORS)
      return nativeFetch(url, init);
    }
  };
})();
