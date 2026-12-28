# DELTARUNE Preview — DesmanTranslate

Расширение для браузера (Manifest V3, Firefox 109+ / Chromium), которое показывает живой внутриигровой предпросмотр строки DELTARUNE прямо над кнопкой «Добавить перевод» на [desmantranslate.ddns.net](https://desmantranslate.ddns.net/).

## Возможности (Milestone 1 — Preview Only)

- Определяет контекст (Тёмный мир / Светлый мир / Бой / Облачко / UI) по ключу строки.
- Определяет наличие портрета по кодам `\E` / `\F`.
- Рендерит превью на canvas: битмап-шрифты из игры (9 шрифтов из `Deltarune_LineChecker.html`) или векторный 8-bit Operator Plus / свой шрифт.
- Подсветка переполнения: красная зона снизу (строки) + пунктирная красная линия (ширина).
- Сворачиваемый виджет, выбор контекста и портрета, показ оригинала EN с кодами.
- Все настройки сохраняются в `browser.storage.local` и hot-reload.

## Структура

```
extension/
  manifest.json
  src/
    engine.js       — чистый модуль (работает в браузере и Node.js)
    content.js      — content-скрипт (инъекция виджета)
    content.css     — стили виджета
  popup.html/css/js — всплывающее окно настроек
  data/
    fonts.json      — 9 битмап-шрифтов (не изменять)
    en.json         — 16 168 оригинальных строк (не изменять)
    subs.json       — 1 275 подстановок ~1/~2 (не изменять)
  assets/fonts/
    8bitOperatorPlus-Regular.ttf
scripts/
  extract-data.mjs  — скрипт извлечения (не изменять)
tests/
  engine.test.mjs   — node:test
```

## Установка

### Firefox (временная)

1. Откройте `about:debugging#/runtime/this-firefox`.
2. Нажмите **«Загрузить временное дополнение»** (Load Temporary Add-on).
3. Выберите любой файл внутри папки `extension/` (например `manifest.json`).

### Firefox (постоянная)

```bash
cd extension
zip -r ../deltarune-preview.xpi manifest.json src/*.js src/*.css popup.* data/*.json assets/fonts/*
```

Затем перетащите `.xpi` в `about:addons`.

### Chrome / Chromium

1. Откройте `chrome://extensions/`.
2. Включите **Режим разработчика** (Developer mode).
3. Нажмите **«Загрузить распакованное расширение»** → выберите папку `extension/`.

## Повторное извлечение данных

Если нужно обновить `fonts.json` / `en.json` / `subs.json` из новой версии `Deltarune_LineChecker.html`:

```bash
node scripts/extract-data.mjs /путь/к/Deltarune_LineChecker.html
```

Скрипт ищет `const DATA = { ... }` в HTML и записывает три файла в `extension/data/`.

## Проверка (gate commands)

```bash
node --test tests/engine.test.mjs
node --check extension/src/engine.js && node --check extension/src/content.js && node --check extension/popup.js
```

## Примечания

- Milestone 1 — **только превью**. Правила линтера из `Deltarune_LineChecker.html` не портированы.
- `engine.js` работает без зависимостей: в браузере через `globalThis.DRPreviewEngine`, в Node.js через `module.exports`.
- Виджет вставляется **перед** flex-обёрткой кнопки «Добавить перевод» внутри `.col-md-4`.
- Активный ключ определяется по `div[id^="str"]` с `background-color: rgb(240, 240, 240)` и курсивом внутри.
- При переключении на другую строку контекст/портрет сбрасываются на «Авто».
