/* Ядро обробки даних: чисті функції без доступу до DOM (формули 1.1, 1.2, 2.1-2.5, алгоритми 2.1, 2.2). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SCHEMA_VERSION = 1;
  var SYMBOLS = ['X', 'O', '.', '+', '#', '*', '@', '%', '&', '=', '~', '^', '/', '\\', '!', '?', 'A', 'B', 'C', 'D', 'E', 'F', 'H', 'K'];
  var LIMITS = { minDim: 1, maxCols: 200, maxRows: 500, minBead: 0.5, maxBead: 20 };

  /* Формула (2.1): номер елемента масиву cells для клітинки (r, c) */
  function idx(r, c, n) { return r * n + c; }

  /* Формули (2.2), (2.3) */
  function mirrorCol(c, n) { return n - 1 - c; }
  function mirrorRow(r, m) { return m - 1 - r; }

  /* Клітинки, які зафарбовуються разом з (r, c) у режимі симетрії.
     mode: 'none' | 'v' (вертикальна вісь) | 'h' (горизонтальна вісь) | 'both' */
  function symmetricCells(r, c, n, m, mode) {
    var set = {};
    var out = [];
    function add(rr, cc) {
      var i = idx(rr, cc, n);
      if (!set[i]) { set[i] = true; out.push(i); }
    }
    add(r, c);
    if (mode === 'v' || mode === 'both') add(r, mirrorCol(c, n));
    if (mode === 'h' || mode === 'both') add(mirrorRow(r, m), c);
    if (mode === 'both') add(mirrorRow(r, m), mirrorCol(c, n));
    return out;
  }

  /* Алгоритм 2.1: заливка області обходом у ширину. Повертає кількість змінених клітинок. */
  function floodFill(cells, n, m, s, k) {
    var old = cells[s];
    if (old === k) return 0;
    var queue = [s];
    var head = 0;
    var changed = 1;
    cells[s] = k;
    while (head < queue.length) {
      var i = queue[head++];
      var r = Math.floor(i / n), c = i % n;
      var nb = [];
      if (r > 0) nb.push(idx(r - 1, c, n));
      if (r < m - 1) nb.push(idx(r + 1, c, n));
      if (c > 0) nb.push(idx(r, c - 1, n));
      if (c < n - 1) nb.push(idx(r, c + 1, n));
      for (var q = 0; q < nb.length; q++) {
        var j = nb[q];
        if (cells[j] === old) { cells[j] = k; queue.push(j); changed++; }
      }
    }
    return changed;
  }

  /* Алгоритм 2.2: підрахунок бісеру за кольорами та схема рядів (формула 1.2) */
  function countBeads(cells, n, m, palette) {
    var totals = {};
    for (var p = 0; p < palette.length; p++) totals[palette[p].id] = 0;
    var rows = [];
    for (var r = 0; r < m; r++) {
      var groups = [];
      for (var c = 0; c < n; c++) {
        var k = cells[r * n + c];
        if (k === -1) continue;
        totals[k] = (totals[k] || 0) + 1;
        var last = groups.length ? groups[groups.length - 1] : null;
        if (last && last.k === k) last.count++;
        else groups.push({ k: k, count: 1 });
      }
      rows.push(groups);
    }
    var total = 0;
    for (var key in totals) total += totals[key];
    return { totals: totals, rows: rows, total: total };
  }

  function symbolOf(palette, k) {
    for (var i = 0; i < palette.length; i++) if (palette[i].id === k) return palette[i].symbol;
    return '?';
  }

  /* Текстовий запис ряду: «1×X, 2×O, 1×X» */
  function rowToText(groups, palette) {
    if (!groups.length) return '—';
    return groups.map(function (g) { return g.count + '×' + symbolOf(palette, g.k); }).join(', ');
  }

  /* Формули (1.1) і (2.4): розміри виробу */
  function sizeMM(n, m, w, h) { return { W: n * w, L: m * h }; }
  function sizeCm(n, m, w, h) { return { W: (n * w) / 10, L: (m * h) / 10 }; }

  /* Формула (2.5): розмір клітинки на екрані */
  function cellPx(w, h, s) { return { w: s * w, h: s * h }; }

  function defaultPalette() {
    return [
      { id: 0, name: 'червоний', hex: '#C0392B', symbol: 'X' },
      { id: 1, name: 'чорний', hex: '#000000', symbol: 'O' },
      { id: 2, name: 'білий', hex: '#FFFFFF', symbol: '.' },
      { id: 3, name: 'синій', hex: '#2459A6', symbol: '+' },
      { id: 4, name: 'жовтий', hex: '#E8B923', symbol: '#' },
      { id: 5, name: 'зелений', hex: '#2E7D32', symbol: '*' }
    ];
  }

  function uuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (ch) {
      var r = Math.random() * 16 | 0;
      return (ch === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }

  function newPattern(opts) {
    opts = opts || {};
    var cols = opts.cols || 12, rows = opts.rows || 20;
    var now = new Date().toISOString();
    var cells = new Array(cols * rows);
    for (var i = 0; i < cells.length; i++) cells[i] = -1;
    return {
      id: uuid(),
      name: opts.name || 'Новий візерунок',
      technique: 'loom',
      cols: cols,
      rows: rows,
      beadW: opts.beadW || 2.6,
      beadH: opts.beadH || 3.0,
      palette: opts.palette || defaultPalette(),
      cells: cells,
      createdAt: now,
      updatedAt: now,
      schemaVersion: SCHEMA_VERSION
    };
  }

  /* Зміна розмірів сітки зі збереженням наявного вмісту (прив'язка до лівого верхнього кута) */
  function resizeGrid(cells, n, m, n2, m2) {
    var out = new Array(n2 * m2);
    for (var i = 0; i < out.length; i++) out[i] = -1;
    for (var r = 0; r < Math.min(m, m2); r++)
      for (var c = 0; c < Math.min(n, n2); c++) out[r * n2 + c] = cells[r * n + c];
    return out;
  }

  function nextPaletteId(palette) {
    var max = -1;
    palette.forEach(function (p) { if (p.id > max) max = p.id; });
    return max + 1;
  }

  function nextSymbol(palette) {
    var used = {};
    palette.forEach(function (p) { used[p.symbol] = true; });
    for (var i = 0; i < SYMBOLS.length; i++) if (!used[SYMBOLS[i]]) return SYMBOLS[i];
    return '?';
  }

  /* Перевірка запису перед імпортом з JSON. Повертає рядок з помилкою або null. */
  function validatePattern(p) {
    if (!p || typeof p !== 'object') return 'Файл не є об\'єктом JSON';
    if (typeof p.name !== 'string') return 'Немає поля name';
    if (p.technique !== 'loom') return 'Непідтримувана техніка: ' + p.technique;
    if (!Number.isInteger(p.cols) || p.cols < LIMITS.minDim || p.cols > LIMITS.maxCols) return 'Некоректне значення cols';
    if (!Number.isInteger(p.rows) || p.rows < LIMITS.minDim || p.rows > LIMITS.maxRows) return 'Некоректне значення rows';
    if (!(p.beadW >= LIMITS.minBead && p.beadW <= LIMITS.maxBead)) return 'Некоректне значення beadW';
    if (!(p.beadH >= LIMITS.minBead && p.beadH <= LIMITS.maxBead)) return 'Некоректне значення beadH';
    if (!Array.isArray(p.palette) || !p.palette.length) return 'Порожня палітра';
    var ids = {};
    for (var i = 0; i < p.palette.length; i++) {
      var e = p.palette[i];
      if (!Number.isInteger(e.id) || ids[e.id]) return 'Некоректний id у палітрі';
      if (!/^#[0-9a-fA-F]{6}$/.test(e.hex)) return 'Некоректний колір hex: ' + e.hex;
      if (typeof e.symbol !== 'string' || !e.symbol) return 'Немає символу кольору';
      ids[e.id] = true;
    }
    if (!Array.isArray(p.cells) || p.cells.length !== p.cols * p.rows) return 'Довжина cells не дорівнює cols × rows';
    for (var j = 0; j < p.cells.length; j++) {
      var v = p.cells[j];
      if (v !== -1 && !ids[v]) return 'Клітинка ' + j + ' посилається на неіснуючий колір';
    }
    if (p.schemaVersion > SCHEMA_VERSION) return 'Файл створено новішою версією (schemaVersion ' + p.schemaVersion + ')';
    return null;
  }

  return {
    SCHEMA_VERSION: SCHEMA_VERSION, LIMITS: LIMITS, idx: idx, mirrorCol: mirrorCol, mirrorRow: mirrorRow,
    symmetricCells: symmetricCells, floodFill: floodFill, countBeads: countBeads, rowToText: rowToText,
    sizeMM: sizeMM, sizeCm: sizeCm, cellPx: cellPx, defaultPalette: defaultPalette, newPattern: newPattern,
    resizeGrid: resizeGrid, nextPaletteId: nextPaletteId, nextSymbol: nextSymbol, validatePattern: validatePattern, uuid: uuid
  };
});
