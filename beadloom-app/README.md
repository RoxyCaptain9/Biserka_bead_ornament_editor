# Редактор схем для бісероплетіння (PWA)

Веб-застосунок до курсової роботи. Працює повністю в браузері, без сервера та бази даних.

## Запуск
1. Відкрийте термінал у цій папці.
2. `python -m http.server 8080`
3. Відкрийте http://localhost:8080 у браузері.

Після першого завантаження Service Worker кешує файли, і застосунок працює без мережі.

## Тестовий приклад
Кнопка «Імпорт JSON» → `examples/rozeta.json` (візерунок «Розета» 17 × 26).

## Тести
- Модульні (Node.js 20+): `node --test tests/core.test.js`
- Браузерні (Python, Playwright, Chrome): `tests/browser_test.py`. У скрипті треба змінити шляхи на початку файлу (ROOT, IMG, OUT) і `executable_path` браузера.

## Файли
index.html, style.css, core.js (алгоритми, без DOM), db.js (IndexedDB), app.js (інтерфейс), sw.js (Service Worker), manifest.webmanifest, іконки.

Щоб випустити нову версію, змініть `CACHE` у sw.js.
