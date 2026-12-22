const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const pal = [{ id: 0, name: 'червоний', hex: '#C0392B', symbol: 'X' }, { id: 1, name: 'чорний', hex: '#000000', symbol: 'O' }];
// приклад із п. 2.1.3 курсової: 4 × 3, w = 2.6, h = 3.0
const cells = [0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0];

test('Т1 формула (2.1): індекс клітинки', () => {
  assert.equal(C.idx(0, 0, 4), 0);
  assert.equal(C.idx(1, 2, 4), 6);
  assert.equal(C.idx(2, 3, 4), 11);
});
test('Т2 формули (1.1), (2.4): розміри виробу для прикладу 2.1.3', () => {
  const mm = C.sizeMM(4, 3, 2.6, 3.0);
  assert.ok(Math.abs(mm.W - 10.4) < 1e-9 && Math.abs(mm.L - 9.0) < 1e-9);
  const cm = C.sizeCm(4, 3, 2.6, 3.0);
  assert.ok(Math.abs(cm.W - 1.04) < 1e-9 && Math.abs(cm.L - 0.9) < 1e-9);
});
test('Т3 формула (1.1): виріб 16 см у ширину з намистиною 2,6 мм → 61 стовпець', () => {
  assert.ok(Math.abs(C.sizeCm(61, 1, 2.6, 3).W - 15.86) < 1e-9);
});
test('Т4 формула (2.5): розмір клітинки на екрані', () => {
  const p = C.cellPx(2.6, 3.0, 8);
  assert.ok(Math.abs(p.w - 20.8) < 1e-9 && p.h === 24);
});
test('Т5 формули (2.2), (2.3): дзеркальні координати', () => {
  assert.equal(C.mirrorCol(0, 10), 9);
  assert.equal(C.mirrorCol(4, 10), 5);
  assert.equal(C.mirrorRow(2, 7), 4);
});
test('Т6 симетрія: кількість клітинок за режимами', () => {
  assert.equal(C.symmetricCells(1, 2, 10, 8, 'none').length, 1);
  assert.equal(C.symmetricCells(1, 2, 10, 8, 'v').length, 2);
  assert.equal(C.symmetricCells(1, 2, 10, 8, 'h').length, 2);
  assert.equal(C.symmetricCells(1, 2, 10, 8, 'both').length, 4);
});
test('Т7 симетрія: клітинка на осі не дублюється (непарна ширина)', () => {
  assert.equal(C.symmetricCells(0, 2, 5, 4, 'v').length, 1);
  assert.equal(C.symmetricCells(1, 2, 5, 3, 'both').length, 1);
});
test('Т8 підрахунок бісеру (1.2): приклад 2.1.3 дає 6 і 6', () => {
  const r = C.countBeads(cells, 4, 3, pal);
  assert.equal(r.totals[0], 6); assert.equal(r.totals[1], 6); assert.equal(r.total, 12);
});
test('Т9 схема рядів: «1×X, 2×O, 1×X»', () => {
  const r = C.countBeads(cells, 4, 3, pal);
  assert.equal(C.rowToText(r.rows[0], pal), '1×X, 2×O, 1×X');
  assert.equal(C.rowToText(r.rows[1], pal), '1×O, 2×X, 1×O');
});
test('Т10 порожні клітинки не враховуються, порожній ряд позначається «—»', () => {
  const r = C.countBeads([-1, -1, 0, -1, -1, -1], 3, 2, pal);
  assert.equal(r.total, 1);
  assert.equal(C.rowToText(r.rows[1], pal), '—');
});
test('Т11 алгоритм 2.1: заливка не виходить за межі контуру', () => {
  // 0 0 1
  // 0 1 1
  // 1 1 0
  const a = [0, 0, 1, 0, 1, 1, 1, 1, 0];
  const changed = C.floodFill(a, 3, 3, 0, 2);
  assert.equal(changed, 3);
  assert.deepEqual(a, [2, 2, 1, 2, 1, 1, 1, 1, 0]);
});
test('Т12 алгоритм 2.1: заливка тим самим кольором нічого не змінює', () => {
  const a = [0, 0, 0, 0]; assert.equal(C.floodFill(a, 2, 2, 0, 0), 0);
});
test('Т13 заливка порожньої сітки заповнює всі клітинки', () => {
  const a = new Array(20 * 15).fill(-1); assert.equal(C.floodFill(a, 20, 15, 0, 1), 300);
  assert.ok(a.every(v => v === 1));
});
test('Т14 діагональні клітинки не вважаються сусідніми', () => {
  const a = [0, 1, 1, 0]; C.floodFill(a, 2, 2, 0, 5); assert.deepEqual(a, [5, 1, 1, 0]);
});
test('Т15 зміна розмірів сітки зберігає наявний вміст', () => {
  const r = C.resizeGrid([0, 1, 1, 0], 2, 2, 3, 3);
  assert.deepEqual(r, [0, 1, -1, 1, 0, -1, -1, -1, -1]);
  assert.deepEqual(C.resizeGrid([0, 1, 1, 0], 2, 2, 1, 1), [0]);
});
test('Т16 новий візерунок має коректну структуру', () => {
  const p = C.newPattern({ cols: 5, rows: 4 });
  assert.equal(p.cells.length, 20); assert.ok(p.cells.every(v => v === -1));
  assert.equal(p.technique, 'loom'); assert.equal(p.schemaVersion, 1); assert.equal(C.validatePattern(p), null);
});
test('Т17 перевірка імпорту: некоректні дані відхиляються', () => {
  const ok = C.newPattern({ cols: 3, rows: 2 });
  assert.equal(C.validatePattern(ok), null);
  const bad1 = JSON.parse(JSON.stringify(ok)); bad1.cells.pop();
  assert.match(C.validatePattern(bad1), /cells/);
  const bad2 = JSON.parse(JSON.stringify(ok)); bad2.cells[0] = 99;
  assert.match(C.validatePattern(bad2), /неіснуючий/);
  const bad3 = JSON.parse(JSON.stringify(ok)); bad3.palette[0].hex = 'red';
  assert.match(C.validatePattern(bad3), /hex/);
  const bad4 = JSON.parse(JSON.stringify(ok)); bad4.cols = 0;
  assert.match(C.validatePattern(bad4), /cols/);
  const bad5 = JSON.parse(JSON.stringify(ok)); bad5.schemaVersion = 7;
  assert.match(C.validatePattern(bad5), /новішою/);
  assert.ok(C.validatePattern(null)); assert.ok(C.validatePattern('abc'));
});
test('Т18 наступний id і символ палітри не повторюються', () => {
  const p = C.defaultPalette();
  assert.equal(C.nextPaletteId(p), 6);
  assert.ok(!p.some(e => e.symbol === C.nextSymbol(p)));
});
test('Т19 продуктивність: підрахунок і заливка сітки 200 × 500', () => {
  const n = 200, m = 500, a = new Array(n * m).fill(-1);
  const t0 = process.hrtime.bigint();
  C.floodFill(a, n, m, 0, 0); C.countBeads(a, n, m, pal);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('   час, мс:', ms.toFixed(1)); assert.ok(ms < 500);
});
