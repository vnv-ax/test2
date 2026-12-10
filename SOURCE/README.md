# Текст

Приложение про один текст за раз. WinForms (.NET 9, x64) + WebView2 + TipTap. Данные не уходят в сеть.

## Сборка (Windows)

Нужны: .NET 9 SDK, Node 20+, WebView2 Runtime (есть в Windows 11).

```bat
build.cmd
```

или вручную:

```bat
cd web
npm install
npm run build        :: копирует шрифты и словарь, собирает web\dist
cd ..
dotnet publish -c Release -r win-x64 --self-contained false
```

Результат: `bin\Release\net9.0-windows\win-x64\publish\Tekst.exe` и рядом `wwwroot\`.

Разработка интерфейса в браузере: `cd web && npm run dev`. Без WinForms файлы сохраняются скачиванием.

## Устройство

```
Tekst.csproj, Program.cs, MainForm.cs   окно без рамки, WebView2, сеть закрыта, сохранение файлов и PDF
web/
  index.html, print.html                интерфейс и страница печати PDF
  src/main.js                           сборка всего: лента, листы, шторка, F10, архив, автосохранение
  src/idb.js, crypto.js                 IndexedDB; AES-GCM, ключ из пароля (PBKDF2); пароль не хранится
  src/store.js                          защита текста: резерв …lost-дата, запись только после чтения
  src/editor.js                         TipTap: клавиши по физическим кодам, вставка Markdown / простая
  src/typography.js                     «ёлочки», тире, многоточие, неразрывные пробелы (при наборе)
  src/spell.*.js                        орфография: воркер, кэш слов, декорации .sp (бледнее, не подчёркнуто)
  src/marks.*.js                        акценты и закладки; marks.geometry.js — общая геометрия строк
  src/censor.js                         цензурные полосы
  src/caret.js, softscroll.js           каретка и мягкий скролл
  src/exporters.js                      txt, md, docx
```

## Что настроить

* `web/src/config.js` — имя автора (окно «Автор»), значения по умолчанию.
* Шрифты и словарь берутся из npm (`@fontsource/*`, `dictionary-ru`) и копируются локально, CDN нет.
