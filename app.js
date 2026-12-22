/* Інтерфейс і керування: полотно (Canvas), інструменти, палітра, результати, збереження, експорт. */
(function () {
  'use strict';
  var C = window.Core, DB = window.DB;
  var $ = function (id) { return document.getElementById(id); };
  var MARGIN = 28;                 // поле під нумерацію рядів і стовпців, пікселів
  var UNDO_LIMIT = 100;

  var state = {
    pattern: null, tool: 'pencil', sym: 'none', cur: 0, s: 8,
    showGrid: true, showSymbols: false, reverse: false,
    under: null, underAlpha: 0.5, undo: [], redo: [], selColor: null
  };
  window.__app = { state: state };

  var canvas = $('canvas'), ctx = canvas.getContext('2d');

  /* ---------- допоміжне ---------- */
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function setSaveState(txt) { $('saveState').textContent = txt; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fmt(x, d) { return x.toFixed(d).replace('.', ','); }
  function contrast(hex) {
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 > 140 ? '#000' : '#fff';
  }
  function colorById(id) {
    var p = state.pattern.palette;
    for (var i = 0; i < p.length; i++) if (p[i].id === id) return p[i];
    return null;
  }

  /* ---------- збереження ---------- */
  var saveTimer = null;
  function save() {
    var p = state.pattern;
    p.updatedAt = new Date().toISOString();
    setSaveState('Збереження…');
    return DB.savePattern(p).then(function () {
      return DB.setSetting('lastPatternId', p.id);
    }).then(function () { setSaveState('Збережено'); }).catch(function (e) {
      setSaveState('Помилка збереження'); toast('Не вдалося зберегти: ' + (e && e.message ? e.message : e));
    });
  }
  function saveSettings() {
    DB.setSetting('view', { s: state.s, showGrid: state.showGrid, showSymbols: state.showSymbols, language: 'uk' });
  }

  /* ---------- скасування ---------- */
  function snapshot() {
    var p = state.pattern;
    return { cols: p.cols, rows: p.rows, beadW: p.beadW, beadH: p.beadH, cells: p.cells.slice(), palette: clone(p.palette) };
  }
  function restore(snap) {
    var p = state.pattern;
    p.cols = snap.cols; p.rows = snap.rows; p.beadW = snap.beadW; p.beadH = snap.beadH;
    p.cells = snap.cells.slice(); p.palette = clone(snap.palette);
    if (!colorById(state.cur)) state.cur = p.palette[0].id;
  }
  function pushUndo() {
    state.undo.push(snapshot());
    if (state.undo.length > UNDO_LIMIT) state.undo.shift();
    state.redo = [];
    updateUndoButtons();
  }
  function undo() {
    if (!state.undo.length) return;
    state.redo.push(snapshot()); restore(state.undo.pop()); afterChange(true);
  }
  function redo() {
    if (!state.redo.length) return;
    state.undo.push(snapshot()); restore(state.redo.pop()); afterChange(true);
  }
  function updateUndoButtons() {
    $('btnUndo').disabled = !state.undo.length; $('btnRedo').disabled = !state.redo.length;
  }

  /* ---------- малювання на екрані ---------- */
  var NET_COLS = 100, DX = 2.2;   // півкрок вузлів у діаметрах бісерини
  function parseLinks(t) {
    var a = String(t).split(/[^0-9]+/).filter(Boolean).map(Number);
    return a.length && a.length <= 30 && a.every(function (k) { return k >= 1 && k <= 20; }) ? a : null;
  }
  function netBeads(net) {
    var D = net.d, out = [], y = [0.5];
    net.links.forEach(function (k, j) { y.push(y[j] + k + 1); });
    y.forEach(function (yy, j) { for (var i = 0; i <= D - (j % 2); i++) out.push({ x: .5 + (i + (j % 2) / 2) * 2 * DX, y: yy, key: 'n' + j + '.' + i }); });
    net.links.forEach(function (k, j) {
      for (var i = 0; i < D; i++) for (var h = 0; h < 2; h++) {
        var xe = .5 + (i + h) * 2 * DX, xo = .5 + (i + .5) * 2 * DX;
        var a = j % 2 ? xo : xe, b = j % 2 ? xe : xo;
        for (var t = 1; t <= k; t++) out.push({ x: Math.min(Math.max(a + (b - a) * t / (k + 1), Math.min(a, b) + .52), Math.max(a, b) - .52), y: y[j] + (y[j + 1] - y[j]) * t / (k + 1), key: j + '.' + i + '.' + h + '.' + t });
      }
    });
    return { beads: out, W: D * 2 * DX + 1, H: y[y.length - 1] + .5 };
  }
  function setNet(p, D, links) {   // кольори переносяться за положенням бісерини
    var old = {};
    if (p.net) netBeads(p.net).beads.forEach(function (b, i) { old[b.key] = p.cells[i]; });
    p.net = { d: D, links: links };
    var beads = netBeads(p.net).beads;
    p.cols = NET_COLS; p.rows = Math.ceil(beads.length / NET_COLS); p.cells = [];
    for (var i = 0; i < p.cols * p.rows; i++) p.cells.push(beads[i] && beads[i].key in old ? old[beads[i].key] : -1);
  }
  function sizeOf(p) {
    if (!p.net) {
      var z = C.sizeCm(p.cols, p.rows, p.beadW, p.beadH);
      if (p.shape === 'brick') z.W += p.beadW / 20;
      return z;
    }
    var g = netBeads(p.net); return { W: g.W * p.beadH / 10, L: g.H * p.beadH / 10 };
  }
  function drawNet(g, u, o) {
    var p = state.pattern, geo = netBeads(p.net);
    g.fillStyle = '#fff'; g.fillRect(0, 0, o.W, o.H);
    drawPhoto(g, u, u, o);
    geo.beads.forEach(function (b, i) {
      var col = colorById(p.cells[i]), x = 6 + b.x * u, y = 6 + b.y * u;
      g.beginPath(); g.arc(x, y, u / 2, 0, 7);
      if (col) { g.fillStyle = col.hex; g.fill(); }
      g.strokeStyle = '#777'; g.lineWidth = 1; g.stroke();
      if (col && o.symbols) { g.fillStyle = contrast(col.hex); g.font = '700 ' + Math.floor(u * .6) + 'px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(col.symbol, x, y); }
    });
  }

  function shift(r, cw) { return state.pattern.shape === 'brick' && r % 2 ? cw / 2 : 0; }
  function gridBox(cw, ch) {
    var p = state.pattern;
    if (p.net) { var n = netBeads(p.net); return { x: 6, y: 6, w: n.W * cw, h: n.H * cw }; }
    return { x: MARGIN, y: MARGIN, w: p.cols * cw, h: p.rows * ch };
  }
  function photoRect(b) {
    var img = state.under;
    if (state.urFor !== img) {   // нове фото: вписати цілим, без спотворення
      var k = Math.min(b.w / img.width, b.h / img.height), w = img.width * k / b.w, h = img.height * k / b.h;
      state.ur = { x: (1 - w) / 2, y: (1 - h) / 2, w: w, h: h }; state.urFor = img;
    }
    var u = state.ur; return { x: b.x + u.x * b.w, y: b.y + u.y * b.h, w: u.w * b.w, h: u.h * b.h };
  }
  function drawPhoto(g, cw, ch, o) {
    if (!o.under || !state.under) return;
    var r = photoRect(gridBox(cw, ch));
    g.save(); g.globalAlpha = state.underAlpha; g.drawImage(state.under, r.x, r.y, r.w, r.h);
    if (state.tool === 'image') { g.globalAlpha = 1; g.strokeStyle = g.fillStyle = '#1565c0'; g.strokeRect(r.x, r.y, r.w, r.h); g.fillRect(r.x + r.w - 7, r.y + r.h - 7, 14, 14); }
    g.restore();
  }
  function geom() {
    if (state.pattern.net) {
      var u = state.s * state.pattern.beadH, nb = netBeads(state.pattern.net);
      return { cw: u, ch: u, W: Math.ceil(nb.W * u + 12), H: Math.ceil(nb.H * u + 12) };
    }
    var p = state.pattern, cp = C.cellPx(p.beadW, p.beadH, state.s);   // формула (2.5)
    return { cw: cp.w, ch: cp.h, W: Math.ceil(MARGIN + (p.cols + (p.shape === 'brick' ? .5 : 0)) * cp.w + 2), H: Math.ceil(MARGIN + p.rows * cp.h + 2) };
  }

  /* Спільна функція відмальовування для екрана й експорту */
  function drawGrid(g, cw, ch, o) {
    var p = state.pattern, n = p.cols, m = p.rows, i, r, c;
    if (p.net) return drawNet(g, cw, o);
    g.fillStyle = '#fff'; g.fillRect(0, 0, o.W, o.H);
    drawPhoto(g, cw, ch, o);
    for (r = 0; r < m; r++) for (c = 0; c < n; c++) {
      var k = p.cells[C.idx(r, c, n)];
      if (k === -1) continue;
      var col = colorById(k);
      g.fillStyle = col ? col.hex : '#f0f';
      if (p.shape === 'round') { g.beginPath(); g.ellipse(MARGIN + (c + .5) * cw, MARGIN + (r + .5) * ch, cw / 2, ch / 2, 0, 0, 7); g.fill(); }
      else g.fillRect(MARGIN + c * cw + shift(r, cw), MARGIN + r * ch, cw, ch);
    }
    if (o.grid && p.shape === 'round') {
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1;
      for (r = 0; r < m; r++) for (c = 0; c < n; c++) { g.beginPath(); g.ellipse(MARGIN + (c + .5) * cw, MARGIN + (r + .5) * ch, cw / 2, ch / 2, 0, 0, 7); g.stroke(); }
    } else if (o.grid && p.shape === 'brick') {
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1;
      for (r = 0; r < m; r++) for (c = 0; c < n; c++) g.strokeRect(MARGIN + c * cw + shift(r, cw), MARGIN + r * ch, cw, ch);
    } else if (o.grid) {
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1; g.beginPath();
      for (c = 0; c <= n; c++) { var x = Math.round(MARGIN + c * cw) + .5; g.moveTo(x, MARGIN); g.lineTo(x, MARGIN + m * ch); }
      for (r = 0; r <= m; r++) { var y = Math.round(MARGIN + r * ch) + .5; g.moveTo(MARGIN, y); g.lineTo(MARGIN + n * cw, y); }
      g.stroke();
    }
    if (o.symbols) {
      g.font = '700 ' + Math.max(8, Math.floor(Math.min(cw, ch) * .6)) + 'px Arial, Helvetica, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (r = 0; r < m; r++) for (c = 0; c < n; c++) {
        var kk = p.cells[C.idx(r, c, n)]; if (kk === -1) continue;
        var cc = colorById(kk); if (!cc) continue;
        g.fillStyle = contrast(cc.hex); g.fillText(cc.symbol, MARGIN + (c + .5) * cw + shift(r, cw), MARGIN + (r + .5) * ch);
      }
    }
    // осі симетрії
    if (o.axes) {
      g.save(); g.strokeStyle = '#1565c0'; g.setLineDash([6, 4]); g.lineWidth = 1.5; g.beginPath();
      if (state.sym === 'v' || state.sym === 'both') { g.moveTo(MARGIN + n * cw / 2, MARGIN); g.lineTo(MARGIN + n * cw / 2, MARGIN + m * ch); }
      if (state.sym === 'h' || state.sym === 'both') { g.moveTo(MARGIN, MARGIN + m * ch / 2); g.lineTo(MARGIN + n * cw, MARGIN + m * ch / 2); }
      g.stroke(); g.restore();
    }
    // нумерація
    g.fillStyle = '#555'; g.font = '11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    var stepC = cw < 14 ? 5 : 1, stepR = ch < 14 ? 5 : 1;
    for (c = 0; c < n; c++) if ((c + 1) % stepC === 0 || c === 0) g.fillText(String(c + 1), MARGIN + (c + .5) * cw, MARGIN / 2);
    g.textAlign = 'right';
    for (r = 0; r < m; r++) if ((r + 1) % stepR === 0 || r === 0) g.fillText(String(r + 1), MARGIN - 5, MARGIN + (r + .5) * ch);
  }

  function render() {
    var g = geom();
    var d = window.devicePixelRatio || 1;
    canvas.width = Math.round(g.W * d); canvas.height = Math.round(g.H * d);
    canvas.style.width = g.W + 'px'; canvas.style.height = g.H + 'px'; ctx.setTransform(d, 0, 0, d, 0, 0);
    drawGrid(ctx, g.cw, g.ch, { W: g.W, H: g.H, grid: state.showGrid, symbols: state.showSymbols, under: true, axes: true });
    syncPhoto();
  }

  /* ---------- панель результатів ---------- */
  function schemeText() {
    var p = state.pattern, res = C.countBeads(p.cells, p.cols, p.rows, p.palette);
    if (p.net) return p.net.links.map(function (k, j) { return 'Ряд ' + (j + 1) + ': по ' + k + ' біс. між вузлами'; }).join('\n');
    var order = []; for (var r = 0; r < p.rows; r++) order.push(r);
    if (state.reverse) order.reverse();
    return order.map(function (r) { return 'Ряд ' + (r + 1) + ': ' + C.rowToText(res.rows[r], p.palette); }).join('\n');
  }
  function renderResults() {
    var p = state.pattern, res = C.countBeads(p.cells, p.cols, p.rows, p.palette);
    var sz = sizeOf(p);
    $('sizeOut').textContent = fmt(sz.W, 1) + ' × ' + fmt(sz.L, 1) + ' см';
    $('cellOut').textContent = p.net ? p.net.d + ' ромбів, ' + netBeads(p.net).beads.length + ' бісерин у сітці' : p.cols + ' × ' + p.rows + ' намистин; намистина ' + fmt(p.beadW, 1) + ' × ' + fmt(p.beadH, 1) + ' мм';
    var tb = $('countTable').tBodies[0]; tb.innerHTML = '';
    p.palette.forEach(function (e) {
      var tr = document.createElement('tr'), td1 = document.createElement('td'), dot = document.createElement('span');
      dot.className = 'dot'; dot.style.background = e.hex; td1.appendChild(dot);
      td1.appendChild(document.createTextNode(e.name || e.hex));
      var td2 = document.createElement('td'); td2.textContent = e.symbol;
      var td3 = document.createElement('td'); td3.textContent = String(res.totals[e.id] || 0);
      tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3); tb.appendChild(tr);
    });
    var tf = $('countTable').tFoot; tf.innerHTML = '<tr><td colspan="2">Разом</td><td>' + res.total + '</td></tr>';
    $('scheme').textContent = schemeText();
  }

  /* ---------- палітра й параметри ---------- */
  function renderPalette() {
    var p = state.pattern, box = $('palette'); box.innerHTML = '';
    p.palette.forEach(function (e) {
      var b = document.createElement('button'); b.type = 'button';
      b.className = 'swatch' + (e.id === state.cur ? ' sel' : '');
      b.style.background = e.hex; b.style.color = contrast(e.hex); b.textContent = e.symbol;
      b.title = (e.name || e.hex) + ' (клік — вибрати, подвійний клік — редагувати)';
      b.dataset.id = e.id;
      b.addEventListener('click', function () { state.cur = e.id; renderPalette(); showColorEdit(); });
      box.appendChild(b);
    });
    var add = document.createElement('button'); add.type = 'button'; add.className = 'swatch add';
    add.textContent = '+'; add.title = 'Додати колір'; add.addEventListener('click', addColor);
    box.appendChild(add);
  }
  function addColor() {
    var p = state.pattern; pushUndo();
    var e = { id: C.nextPaletteId(p.palette), name: '', hex: '#7A4FB3', symbol: C.nextSymbol(p.palette) };
    p.palette.push(e); state.cur = e.id; afterChange(true);
    $('colHex').click();
  }
  function showColorEdit() {
    var e = colorById(state.cur); if (!e) return;
    $('colName').value = e.name || ''; $('colHex').value = e.hex; $('colSymbol').value = e.symbol;
  }
  function fillParams() {
    var p = state.pattern;
    $('netBox').hidden = !p.net;
    ['pCols', 'pRows'].forEach(function (id) { $(id).closest('label').hidden = !!p.net; });
    if (p.net) { $('netD').value = p.net.d; $('netLinks').value = p.net.links.join(','); }
    $('pName').value = p.name; $('pCols').value = p.cols; $('pRows').value = p.rows;
    $('pBeadW').value = p.beadW; $('pBeadH').value = p.beadH; $('paramMsg').textContent = '';
  }

  /* ---------- єдина точка оновлення після зміни ---------- */
  function afterChange(doSave) {
    render(); renderResults(); renderPalette(); showColorEdit(); fillParams(); updateUndoButtons();
    if (doSave) save();
  }

  /* ---------- дії над клітинками ---------- */
  function cellAt(ev) {
    var p = state.pattern, g = geom(), rect = canvas.getBoundingClientRect();
    if (p.net) {
      var nx = (ev.clientX - rect.left - 6) / g.cw, ny = (ev.clientY - rect.top - 6) / g.ch;
      var hit = netBeads(p.net).beads.findIndex(function (b) { return Math.hypot(b.x - nx, b.y - ny) <= .6; });
      return hit < 0 ? null : { r: Math.floor(hit / p.cols), c: hit % p.cols };
    }
    var x = (ev.clientX - rect.left) * (g.W / rect.width) - MARGIN;
    var y = (ev.clientY - rect.top) * (g.H / rect.height) - MARGIN;
    var r = Math.floor(y / g.ch), c = Math.floor((x - shift(r, g.cw)) / g.cw);
    if (c < 0 || r < 0 || c >= p.cols || r >= p.rows) return null;
    return { r: r, c: c };
  }
  function paint(r, c, value) {
    var p = state.pattern;
    if (p.net) {
      var i = r * p.cols + c; p.cells[i] = value;
      if (state.sym === 'v' || state.sym === 'both') {
        var nb = netBeads(p.net), b = nb.beads[i];
        var m = nb.beads.findIndex(function (q) { return Math.abs(q.x - (nb.W - b.x)) < .01 && Math.abs(q.y - b.y) < .01; });
        if (m >= 0) p.cells[m] = value;
      }
      return;
    }
    C.symmetricCells(r, c, p.cols, p.rows, state.sym).forEach(function (i) { p.cells[i] = value; });
  }
  function line(a, b, fn) {
    var steps = Math.max(Math.abs(b.r - a.r), Math.abs(b.c - a.c)) || 1;
    for (var t = 0; t <= steps; t++) fn(Math.round(a.r + (b.r - a.r) * t / steps), Math.round(a.c + (b.c - a.c) * t / steps));
  }

  var photo = null;
  function canvasXY(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  var view = $('scroll'), ghost = $('ghost'), handle = $('handle'), ghostFor = null;
  function syncPhoto() {   // копія фото позаду полотна, щоб його було видно й за межами сітки
    if (!state.under && state.tool === 'image') { state.tool = 'pencil'; setActive('toolGroup', 'tool', state.tool); canvas.style.cursor = 'crosshair'; }
    var on = !!state.under && !!state.pattern, edit = on && state.tool === 'image';
    ghost.hidden = !on; handle.hidden = !edit; ghost.classList.toggle('edit', edit);
    $('btnPhoto').classList.toggle('active', state.tool === 'image');
    if (!on) return;
    var g = geom(), r = photoRect(gridBox(g.cw, g.ch)), t = canvas.style.transform;
    if (ghostFor !== state.under) {
      var img = state.under, k = Math.min(1, 1600 / Math.max(img.width, img.height));
      ghost.width = img.width * k; ghost.height = img.height * k;
      ghost.getContext('2d').drawImage(img, 0, 0, ghost.width, ghost.height); ghostFor = img;
    }
    var x = canvas.offsetLeft + r.x, y = canvas.offsetTop + r.y;
    Object.assign(ghost.style, { left: x + 'px', top: y + 'px', width: r.w + 'px', height: r.h + 'px', opacity: state.underAlpha, transform: t });
    Object.assign(handle.style, { left: x + r.w - 8 + 'px', top: y + r.h - 8 + 'px', transform: t });
  }
  view.addEventListener('pointerdown', function (e) {
    if (state.tool !== 'image' || !state.under) return;
    e.preventDefault();
    var g = geom(), b = gridBox(g.cw, g.ch); photoRect(b);
    photo = { size: e.target === handle, q: canvasXY(e), b: b, u: Object.assign({}, state.ur) }; view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', function (e) {
    if (!photo) return;
    var q = canvasXY(e), dx = (q.x - photo.q.x) / photo.b.w, dy = (q.y - photo.q.y) / photo.b.h, u = photo.u;
    if (!photo.size) state.ur = { x: u.x + dx, y: u.y + dy, w: u.w, h: u.h };
    else {
      var w = Math.max(.05, u.w + dx), h = e.shiftKey ? u.h * w / u.w : Math.max(.05, u.h + dy);
      state.ur = { x: u.x, y: u.y, w: w, h: h };
    }
    render();
  });
  ['pointerup', 'pointercancel'].forEach(function (n) { view.addEventListener(n, function () { photo = null; }); });

  $('btnPhoto').addEventListener('click', function () {
    if (!state.under) { toast('Спочатку виберіть фото'); return; }
    state.tool = 'image'; setActive('toolGroup', 'tool', state.tool); canvas.style.cursor = 'move'; render();
  });
  document.querySelectorAll('[data-img]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var img = state.under, op = btn.dataset.img;
      if (!img) { toast('Спочатку виберіть фото'); return; }
      if (op === 'fit') { state.urFor = null; render(); return; }
      var g = geom(), b = gridBox(g.cw, g.ch); photoRect(b);
      var cv = document.createElement('canvas'), x = cv.getContext('2d'), rot = op === 'rot';
      cv.width = rot ? img.height : img.width; cv.height = rot ? img.width : img.height;
      x.translate(cv.width / 2, cv.height / 2);
      if (rot) x.rotate(Math.PI / 2); else x.scale(op === 'flipH' ? -1 : 1, op === 'flipV' ? -1 : 1);
      x.drawImage(img, -img.width / 2, -img.height / 2);
      if (rot) {
        var u = state.ur, w = u.h * b.h / b.w, h = u.w * b.w / b.h;
        state.ur = { x: u.x + (u.w - w) / 2, y: u.y + (u.h - h) / 2, w: w, h: h };
      }
      state.under = state.urFor = cv; render();
    });
  });

  function setZoom(z) { state.s = Math.min(24, Math.max(1, z)); $('zoom').value = state.s; render(); saveSettings(); }
  function fit() {
    var box = $('scroll'); movePan(0, 0);
    for (var i = 0; i < 2; i++) { var g = geom(); setZoom(state.s * Math.min((box.clientWidth - 20) / g.W, (box.clientHeight - 20) / g.H)); }
  }
  var drawing = false, last = null, start = null, base = null;
  var SHAPES = { line: 1, rect: 1, ellipse: 1 };
  var pan = { x: 0, y: 0 }, grab = null, view = $('scroll');
  function movePan(x, y) { pan.x = x; pan.y = y; canvas.style.transform = 'translate(' + x + 'px,' + y + 'px)'; ghost.style.transform = handle.style.transform = canvas.style.transform; }
  view.addEventListener('pointerdown', function (e) {
    if (state.tool !== 'hand') return;
    e.preventDefault(); grab = { x: e.clientX - pan.x, y: e.clientY - pan.y }; view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', function (e) { if (grab) movePan(e.clientX - grab.x, e.clientY - grab.y); });
  ['pointerup', 'pointercancel'].forEach(function (n) { view.addEventListener(n, function () { grab = null; }); });
  view.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (e.shiftKey || e.deltaX) { movePan(pan.x - (e.deltaX || e.deltaY), pan.y); return; }
    var a = canvas.getBoundingClientRect(), fx = (e.clientX - a.left) / a.width, fy = (e.clientY - a.top) / a.height;
    setZoom(state.s * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
    var b = canvas.getBoundingClientRect();
    movePan(pan.x + e.clientX - b.left - fx * b.width, pan.y + e.clientY - b.top - fy * b.height);
  }, { passive: false });
  function shape(a, b, fn) {
    if (state.tool === 'line') return line(a, b, fn);
    if (state.tool === 'rect') {
      var p1 = { r: a.r, c: b.c }, p2 = { r: b.r, c: a.c };
      line(a, p1, fn); line(p1, b, fn); line(b, p2, fn); line(p2, a, fn); return;
    }
    var cr = (a.r + b.r) / 2, cc = (a.c + b.c) / 2, rr = Math.abs(b.r - a.r) / 2, rc = Math.abs(b.c - a.c) / 2;
    var steps = Math.ceil(8 * (rr + rc)) || 1, prev = null;
    for (var t = 0; t <= steps; t++) {
      var q = 2 * Math.PI * t / steps, pt = { r: Math.round(cr + rr * Math.sin(q)), c: Math.round(cc + rc * Math.cos(q)) };
      line(prev || pt, pt, fn); prev = pt;
    }
  }
  canvas.addEventListener('pointerdown', function (ev) {
    var cell = cellAt(ev); if (!cell || state.tool === 'hand' || state.tool === 'image') return;
    ev.preventDefault();
    var p = state.pattern, i = C.idx(cell.r, cell.c, p.cols);
    if (state.tool === 'pick') {
      var k = p.cells[i]; if (k !== -1) { state.cur = k; renderPalette(); showColorEdit(); }
      return;
    }
    if (p.net && SHAPES[state.tool]) { toast('Для силянки фігури недоступні'); return; }
    pushUndo();
    if (p.net && state.tool === 'fill') {   // перефарбовує всі бісерини того самого кольору
      var was = p.cells[i], count = netBeads(p.net).beads.length;
      p.cells = p.cells.map(function (v, j) { return j < count && v === was ? state.cur : v; });
      afterChange(true); return;
    }
    if (state.tool === 'fill') {
      var newColor = state.cur;
      C.floodFill(p.cells, p.cols, p.rows, i, newColor);              // алгоритм 2.1
      afterChange(true); return;
    }
    drawing = true; last = cell; canvas.setPointerCapture(ev.pointerId);
    start = cell; base = p.cells.slice();
    paint(cell.r, cell.c, state.tool === 'eraser' ? -1 : state.cur);
    render(); renderResults();
  });
  canvas.addEventListener('pointermove', function (ev) {
    var cell = cellAt(ev);
    $('hint').textContent = cell ? 'Ряд ' + (cell.r + 1) + ', стовпець ' + (cell.c + 1) : '';
    if (!drawing || !cell) return;
    var v = state.tool === 'eraser' ? -1 : state.cur;
    if (SHAPES[state.tool]) { state.pattern.cells = base.slice(); shape(start, cell, function (r, c) { paint(r, c, v); }); }
    else if (state.pattern.net) paint(cell.r, cell.c, v);
    else line(last, cell, function (r, c) { paint(r, c, v); });
    last = cell; render(); renderResults();
  });
  function endStroke() { if (!drawing) return; drawing = false; last = null; afterChange(true); }
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  canvas.addEventListener('pointerleave', function () { if (!drawing) $('hint').textContent = ''; });

  /* ---------- керування візерунками ---------- */
  function openPattern(p, noSave) {
    show('editor'); state.under = null; $('fileUnder').value = '';
    movePan(0, 0); state.pattern = p; state.undo = []; state.redo = [];
    state.cur = p.palette[0].id;
    afterChange(!noSave); fit();
  }
  function validateDims(cols, rows, w, h) {
    var L = C.LIMITS;
    if (!Number.isInteger(cols) || cols < L.minDim || cols > L.maxCols) return 'Кількість стовпців має бути цілим числом від 1 до ' + L.maxCols;
    if (!Number.isInteger(rows) || rows < L.minDim || rows > L.maxRows) return 'Кількість рядів має бути цілим числом від 1 до ' + L.maxRows;
    if (!(w >= L.minBead && w <= L.maxBead) || !(h >= L.minBead && h <= L.maxBead)) return 'Розмір намистини має бути від ' + L.minBead + ' до ' + L.maxBead + ' мм';
    return null;
  }

  $('btnApplyParams').addEventListener('click', function () {
    var p = state.pattern, cols = Number($('pCols').value), rows = Number($('pRows').value);
    var w = Number($('pBeadW').value), h = Number($('pBeadH').value), err = validateDims(cols, rows, w, h);
    if (err) { $('paramMsg').textContent = err; return; }
    if ((cols < p.cols || rows < p.rows) && p.cells.some(function (v, i) {
      return v !== -1 && (i % p.cols >= cols || Math.floor(i / p.cols) >= rows);
    }) && !confirm('Зменшення сітки видалить частину візерунка. Продовжити?')) return;
    pushUndo();
    p.name = $('pName').value.trim() || 'Без назви';
    p.cells = C.resizeGrid(p.cells, p.cols, p.rows, cols, rows);
    p.cols = cols; p.rows = rows; p.beadW = w; p.beadH = h;
    afterChange(true);
  });
  $('pName').addEventListener('change', function () { state.pattern.name = $('pName').value.trim() || 'Без назви'; save(); });

  $('btnNew').addEventListener('click', function () { $('newMsg').textContent = ''; $('dlgNew').showModal(); });
  $('formNew').addEventListener('submit', function (ev) {
    var action = ev.submitter ? ev.submitter.value : 'cancel';
    if (action !== 'ok') return;
    var cols = Number($('nCols').value), rows = Number($('nRows').value), w = Number($('nW').value), h = Number($('nH').value);
    var err = validateDims(cols, rows, w, h);
    if (err) { ev.preventDefault(); $('newMsg').textContent = err; return; }
    var np = C.newPattern({ name: $('nName').value.trim() || 'Без назви', cols: cols, rows: rows, beadW: w, beadH: h });
    np.shape = $('nShape').value;
    if (np.shape === 'net') {
      var D = Number($('nD').value), links = parseLinks($('nLinks').value);
      if (!(D >= 1 && D <= 100) || !links) { ev.preventDefault(); $('newMsg').textContent = 'Ромбів 1–100; бісерин між вузлами 1–20, через кому'; return; }
      setNet(np, D, links); openPattern(np); return;
    }
    if ($('nTurn').value) { if (rows > C.LIMITS.maxCols) { ev.preventDefault(); $('newMsg').textContent = 'Для горизонтального положення рядів має бути не більше ' + C.LIMITS.maxCols; return; } rotate(np); }
    openPattern(np);
    if (pendingImage) { state.under = pendingImage; pendingImage = null; render(); }
  });

  function show(view) { document.body.dataset.view = view; }
  function goHome() {
    show('home');
    DB.getSetting('lastPatternId').then(function (id) { return id && DB.getPattern(id); })
      .then(function (p) { $('btnLast').hidden = !p; });
  }
  $('btnPatterns').addEventListener('click', goHome);

  function rotate(p) {   // поворот на 90° за годинниковою стрілкою
    var n = p.cols, m = p.rows, out = [];
    for (var c = 0; c < n; c++) for (var r = m - 1; r >= 0; r--) out.push(p.cells[r * n + c]);
    p.cells = out; p.cols = m; p.rows = n;
    var w = p.beadW; p.beadW = p.beadH; p.beadH = w;
  }
  function rebuild(n, m, get) {   // нова сітка n × m; get(r, c) повертає колір
    var out = [];
    for (var r = 0; r < m; r++) for (var c = 0; c < n; c++) out.push(get(r, c));
    state.pattern.cells = out; state.pattern.cols = n; state.pattern.rows = m;
  }
  function transform(op) {
    var p = state.pattern, n = p.cols, m = p.rows, old = p.cells.slice();
    if (p.net) { toast('Для силянки трансформації поки недоступні'); return; }
    function at(r, c) { return r < m && c < n ? old[r * n + c] : -1; }
    var n2 = n + (op === 'addC') - (op === 'delC') + (op === 'repR' ? n : 0);
    var m2 = m + (op === 'addR') - (op === 'delR') + (op === 'repD' ? m : 0);
    if (op === 'cw' || op === 'ccw') { n2 = m; m2 = n; }
    var box = null;
    if (op === 'trim') {
      old.forEach(function (v, i) {
        if (v === -1) return;
        var r = Math.floor(i / n), c = i % n;
        if (!box) box = { r1: r, r2: r, c1: c, c2: c };
        box.r2 = r; box.c1 = Math.min(box.c1, c); box.c2 = Math.max(box.c2, c);
      });
      if (!box) { toast('Полотно порожнє'); return; }
      n2 = box.c2 - box.c1 + 1; m2 = box.r2 - box.r1 + 1;
    }
    if (n2 < 1 || m2 < 1 || n2 > C.LIMITS.maxCols || m2 > C.LIMITS.maxRows) { toast('Межі: до ' + C.LIMITS.maxCols + ' стовпців і ' + C.LIMITS.maxRows + ' рядів'); return; }
    pushUndo();
    if (op === 'cw') rotate(p);
    else if (op === 'ccw') { rotate(p); rotate(p); rotate(p); }
    else rebuild(n2, m2, function (r, c) {
      if (op === 'left') return at(r, (c + 1) % n);
      if (op === 'right') return at(r, (c + n - 1) % n);
      if (op === 'up') return at((r + 1) % m, c);
      if (op === 'down') return at((r + m - 1) % m, c);
      if (op === 'flipH') return at(r, n - 1 - c);
      if (op === 'flipV') return at(m - 1 - r, c);
      if (op === 'repR') return at(r, c % n);
      if (op === 'repD') return at(r % m, c);
      if (op === 'trim') return at(r + box.r1, c + box.c1);
      return at(r, c);
    });
    afterChange(true);
  }
  $('transform').addEventListener('click', function (e) { var b = e.target.closest('[data-op]'); if (b) transform(b.dataset.op); });
  function toggleTransform() { $('transform').hidden = !$('transform').hidden; }
  $('btnTransform').addEventListener('click', toggleTransform);
  $('scroll').addEventListener('dblclick', function () { if (state.tool === 'hand') toggleTransform(); });

  function newNote() {
    var net = $('nShape').value === 'net';
    $('nNet').hidden = !net;
    ['nTurn', 'nCols', 'nRows', 'nPreset'].forEach(function (id) { $(id).closest('label').hidden = net && id !== 'nPreset'; });
    if (net) {
      var links = parseLinks($('nLinks').value), bh = Number($('nH').value);
      if (links && bh > 0) { var z = sizeOf({ net: { d: Number($('nD').value) || 1, links: links }, beadH: bh }); $('nNote').textContent = 'Приблизно ' + fmt(z.W, 1) + ' см завдовжки і ' + fmt(z.L, 1) + ' см завширшки.'; }
      return;
    }
    var w = Number($('nW').value), h = Number($('nH').value), n = Number($('nCols').value), m = Number($('nRows').value);
    if (!(w > 0 && h > 0)) return;
    $('nNote').innerHTML = 'Зараз вийде приблизно <b>' + fmt(n * w / 10, 1) + ' × ' + fmt(m * h / 10, 1) + ' см</b> (ширина × довжина).<br>' +
      [['Дитячий браслет', 14], ['Дорослий браслет', 17], ['Силянка / ґердан', 38]].map(function (x) {
        return x[0] + ' ' + x[1] + ' см ≈ ' + Math.round(x[1] * 10 / h) + ' рядів';
      }).join('<br>');
  }
  $('formNew').addEventListener('input', function (e) {
    var id = e.target.id;
    if (id === 'nW' || id === 'nH') $('nPreset').value = '';
    if (id === 'nPreset' && e.target.value) {
      var size = e.target.value.split(' '); $('nW').value = size[0]; $('nH').value = size[1];
    }
    var h = Number($('nH').value), len = Number($('nLen').value);
    if ((id === 'nLen' || id === 'nH' || id === 'nPreset') && len > 0 && h > 0) $('nRows').value = Math.round(len * 10 / h);
    if (e.target.id === 'nRows') $('nLen').value = '';
    if ($('nShape').value === 'net' && (id === 'nLen' || id === 'nShape') && len > 0) $('nD').value = Math.min(100, Math.round(len * 10 / (2 * DX * h)));
    newNote();
  });

  // назва, стовпців, довжина см, горизонтально, сітка
  [['Дитячий браслет', 9, 14], ['Дорослий браслет', 11, 17], ['Силянка класична', 9, 38, 1, 'round'],
   ['Широка силянка', 21, 38, 1, 'round'], ['Брелок', 13, 5], ['Сережки', 9, 4]].forEach(function (t) {
    var w = 1.9, h = 2.3, rows = Math.round(t[2] * 10 / h), b = document.createElement('button');
    b.type = 'button'; b.textContent = t[0] + ': ' + t[1] + ' × ' + rows + ' (≈ ' + fmt(t[1] * w / 10, 1) + ' × ' + t[2] + ' см)';
    b.onclick = function () {
      var p = C.newPattern({ name: t[0], cols: t[1], rows: rows, beadW: w, beadH: h });
      p.shape = t[4] || 'rect'; if (t[3]) rotate(p);
      $('dlgTpl').close(); openPattern(p);
    };
    $('tplList').appendChild(b);
  });

  var pendingImage = null;   // фото, перетягнуте на головну
  function loadImage(f, done) {
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () { URL.revokeObjectURL(url); done(img); };
    img.onerror = function () { URL.revokeObjectURL(url); toast('Не вдалося прочитати зображення'); };
    img.src = url;
  }
  $('home').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act;
    if (act === 'new') { pendingImage = null; newNote(); $('btnNew').click(); }
    if (act === 'open') $('fileImport').click();
    if (act === 'tpl') $('dlgTpl').showModal();
    if (act === 'last') DB.getSetting('lastPatternId').then(DB.getPattern).then(function (p) { openPattern(p, true); });
  });
  function takeFile(f) {
    if (!f) return;
    if (f.type.indexOf('image/') === 0) loadImage(f, function (img) { pendingImage = img; $('btnNew').click(); });
    else importFile(f);
  }
  $('home').addEventListener('dragover', function (e) { e.preventDefault(); $('drop').classList.add('over'); });
  $('home').addEventListener('dragleave', function () { $('drop').classList.remove('over'); });
  $('home').addEventListener('drop', function (e) { e.preventDefault(); $('drop').classList.remove('over'); takeFile(e.dataTransfer.files[0]); });

  /* ---------- інструменти, симетрія, вигляд ---------- */
  function setActive(groupId, attr, val) {
    Array.prototype.forEach.call($(groupId).querySelectorAll('button'), function (b) { b.classList.toggle('active', b.dataset[attr] === val); });
  }
  $('toolGroup').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; state.tool = b.dataset.tool; setActive('toolGroup', 'tool', state.tool);
    if (state.tool === 'image' && !state.under) { toast('Спочатку додайте фото: «Зображення під сітку»'); }
    render(); canvas.style.cursor = state.tool === 'hand' ? 'grab' : state.tool === 'image' ? 'move' : 'crosshair';
  });
  $('symGroup').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; state.sym = b.dataset.sym; setActive('symGroup', 'sym', state.sym); render();
  });
  $('btnUndo').addEventListener('click', undo);
  $('btnRedo').addEventListener('click', redo);
  $('zoom').addEventListener('input', function () { state.s = Number($('zoom').value); render(); saveSettings(); });
  $('chkGrid').addEventListener('change', function () { state.showGrid = $('chkGrid').checked; render(); saveSettings(); });
  $('chkSymbols').addEventListener('change', function () { state.showSymbols = $('chkSymbols').checked; render(); saveSettings(); });
  $('chkReverse').addEventListener('change', function () { state.reverse = $('chkReverse').checked; $('scheme').textContent = schemeText(); });
  $('underAlpha').addEventListener('input', function () { state.underAlpha = Number($('underAlpha').value); render(); });
  $('fileUnder').addEventListener('change', function () {
    var f = $('fileUnder').files[0]; if (!f) return;
    var img = new Image(), url = URL.createObjectURL(f);
    img.onload = function () { state.under = img; state.tool = 'image'; setActive('toolGroup', 'tool', state.tool); canvas.style.cursor = 'move'; render(); URL.revokeObjectURL(url); toast('Фото не зберігається разом із візерунком'); };
    img.onerror = function () { toast('Не вдалося прочитати зображення'); };
    img.src = url;
  });
  $('btnClearUnder').addEventListener('click', function () { state.under = null; $('fileUnder').value = ''; render(); });

  /* ---------- редагування палітри ---------- */
  function editColor() {
    var e = colorById(state.cur); if (!e) return;
    var sym = $('colSymbol').value.trim();
    if (!sym) { toast('Символ не може бути порожнім'); return; }
    var dup = state.pattern.palette.some(function (x) { return x.id !== e.id && x.symbol === sym; });
    if (dup) { toast('Цей символ уже використовується іншим кольором'); return; }
    e.name = $('colName').value.trim(); e.hex = $('colHex').value.toUpperCase(); e.symbol = sym;
    render(); renderResults(); renderPalette(); save();
  }
  ['colName', 'colHex', 'colSymbol'].forEach(function (id) { $(id).addEventListener('change', function () { pushUndo(); editColor(); }); });
  $('btnDelColor').addEventListener('click', function () {
    var p = state.pattern, id = state.cur;
    if (p.palette.length <= 1) { toast('У палітрі має лишитися хоча б один колір'); return; }
    var used = p.cells.some(function (v) { return v === id; });
    if (used && !confirm('Колір використовується у візерунку; клітинки з ним стануть порожніми. Продовжити?')) return;
    pushUndo();
    p.cells = p.cells.map(function (v) { return v === id ? -1 : v; });
    p.palette = p.palette.filter(function (e) { return e.id !== id; });
    state.cur = p.palette[0].id; afterChange(true);
  });

  /* ---------- експорт, імпорт, друк ---------- */
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function fileBase() { return state.pattern.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'vizerunok'; }

  /* Зображення схеми: сітка + легенда з кількістю намистин (п. 2.2.6) */
  function buildExportCanvas() {
    var p = state.pattern, s = 10, cp = C.cellPx(p.beadW, p.beadH, s), res = C.countBeads(p.cells, p.cols, p.rows, p.palette);
    var gw = Math.ceil(MARGIN + (p.cols + (p.shape === 'brick' ? .5 : 0)) * cp.w + 2), gh = Math.ceil(MARGIN + p.rows * cp.h + 2);
    if (p.net) { var nb = netBeads(p.net); cp = { w: s * p.beadH, h: s * p.beadH }; gw = Math.ceil(nb.W * cp.w + 12); gh = Math.ceil(nb.H * cp.h + 12); }
    var legendRow = 26, W = Math.max(gw, 360), H = gh + 20 + legendRow * (p.palette.length + 2);
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    drawGrid(g, cp.w, cp.h, { W: W, H: gh, grid: true, symbols: true, under: false, axes: false });
    g.fillStyle = '#fff'; g.fillRect(0, gh, W, H - gh);
    var sz = sizeOf(p), y = gh + 18;
    g.fillStyle = '#000'; g.font = '600 15px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(p.name + ' — ' + fmt(sz.W, 1) + ' × ' + fmt(sz.L, 1) + ' см' + (p.net ? '' : ', ' + p.cols + ' × ' + p.rows + ' намистин'), 10, y);
    g.font = '14px sans-serif';
    p.palette.forEach(function (e, i) {
      var yy = y + legendRow * (i + 1);
      g.fillStyle = e.hex; g.fillRect(10, yy - 10, 20, 20); g.strokeStyle = '#555'; g.strokeRect(10.5, yy - 9.5, 19, 19);
      g.fillStyle = contrast(e.hex); g.font = '700 14px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.fillText(e.symbol, 20, yy);
      g.fillStyle = '#000'; g.font = '14px sans-serif'; g.textAlign = 'left';
      g.fillText((e.name || e.hex) + ': ' + (res.totals[e.id] || 0), 40, yy);
    });
    g.fillText('Разом: ' + res.total, 10, y + legendRow * (p.palette.length + 1));
    return cv;
  }
  $('btnExportPng').addEventListener('click', function () {
    buildExportCanvas().toBlob(function (b) { download(b, fileBase() + '.png'); toast('Схему збережено у PNG'); }, 'image/png');
  });
  $('btnExportJson').addEventListener('click', function () {
    download(new Blob([JSON.stringify(state.pattern, null, 2)], { type: 'application/json' }), fileBase() + '.json');
  });
  function importFile(f) {
    var rd = new FileReader();
    rd.onload = function () {
      var obj;
      try { obj = JSON.parse(rd.result); } catch (e) { toast('Файл не є коректним JSON'); return; }
      var err = C.validatePattern(obj);
      if (err) { toast('Імпорт скасовано: ' + err); return; }
      obj.id = C.uuid(); obj.schemaVersion = C.SCHEMA_VERSION;       // новий id, щоб не перезаписати наявний запис
      openPattern(obj); toast('Візерунок «' + obj.name + '» імпортовано');
    };
    rd.readAsText(f);
  }
  $('fileImport').addEventListener('change', function () { takeFile($('fileImport').files[0]); $('fileImport').value = ''; });
  $('btnPrint').addEventListener('click', function () {
    var p = state.pattern, sz = sizeOf(p), sheet = $('printSheet');
    sheet.innerHTML = '';
    var h = document.createElement('h1'); h.textContent = p.name;
    var info = document.createElement('p'); info.textContent = 'Розмір виробу: ' + fmt(sz.W, 1) + ' × ' + fmt(sz.L, 1) + ' см';
    var img = document.createElement('img'); img.src = buildExportCanvas().toDataURL('image/png'); img.alt = 'Схема';
    var pre = document.createElement('pre'); pre.textContent = schemeText();
    sheet.appendChild(h); sheet.appendChild(info); sheet.appendChild(img); sheet.appendChild(pre);
    setTimeout(function () { window.print(); }, 50);
  });
  $('btnCopyScheme').addEventListener('click', function () {
    var t = schemeText();
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast('Схему рядів скопійовано'); }, function () { toast('Не вдалося скопіювати'); });
  });

  $('btnNet').addEventListener('click', function () {
    var D = Number($('netD').value), links = parseLinks($('netLinks').value);
    if (!(Number.isInteger(D) && D >= 1 && D <= 100) || !links) { toast('Ромбів 1–100; бісерин між вузлами 1–20, через кому'); return; }
    setNet(state.pattern, D, links); state.undo = []; state.redo = []; afterChange(true);
  });
  $('zoomIn').addEventListener('click', function () { setZoom(state.s * 1.2); });
  $('zoomOut').addEventListener('click', function () { setZoom(state.s / 1.2); });
  $('btnFit').addEventListener('click', fit);
  var layout = document.querySelector('.layout'), left = 'full', rightOff = false;
  function panels() {
    layout.classList.toggle('left-mini', left === 'mini'); layout.classList.toggle('left-off', left === 'off');
    layout.classList.toggle('right-off', rightOff);
    $('btnLeft').textContent = left === 'off' ? 'Розгорнути панель »' : left === 'mini' ? '«' : '« Згорнути';
    $('btnLeftMini').textContent = left === 'mini' ? '»' : 'Вузька';
    $('btnLeftMini').title = left === 'mini' ? 'Повна панель' : 'Компактна панель';
    $('btnLeftMini').hidden = left === 'off'; $('btnLeft').title = left === 'off' ? 'Розгорнути панель' : 'Згорнути панель';
    $('btnRight').textContent = rightOff ? '« Розгорнути панель' : 'Згорнути »';
    if (state.pattern) fit();
  }
  $('btnLeft').addEventListener('click', function () { left = left === 'off' ? 'full' : 'off'; panels(); });
  $('btnLeftMini').addEventListener('click', function () { left = left === 'mini' ? 'full' : 'mini'; panels(); });
  $('btnRight').addEventListener('click', function () { rightOff = !rightOff; panels(); });
  panels();
  $('btnClear').addEventListener('click', function () {
    pushUndo(); state.pattern.cells = state.pattern.cells.map(function () { return -1; }); afterChange(true);
    toast('Малюнок стерто. Повернути: Ctrl+Z');
  });
  $('exportMenu').addEventListener('click', function (e) { if (e.target.closest('button')) $('exportMenu').open = false; });

  document.addEventListener('click', function (e) { if (!$('exportMenu').contains(e.target)) $('exportMenu').open = false; });

  /* ---------- гарячі клавіші ---------- */
  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (document.body.dataset.view !== 'editor' || tag === 'input' || tag === 'textarea') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    var map = { p: 'pencil', e: 'eraser', f: 'fill', i: 'pick', h: 'hand', l: 'line', r: 'rect', o: 'ellipse' };
    if (map[e.key.toLowerCase()] && !e.ctrlKey && !e.metaKey) { state.tool = map[e.key.toLowerCase()]; setActive('toolGroup', 'tool', state.tool); canvas.style.cursor = state.tool === 'hand' ? 'grab' : 'crosshair'; }
  });

  /* ---------- запуск ---------- */
  function init() {
    DB.getSetting('view').then(function (v) {
      if (v) {
        state.s = v.s || 8; state.showGrid = v.showGrid !== false; state.showSymbols = !!v.showSymbols;
        $('zoom').value = state.s; $('chkGrid').checked = state.showGrid; $('chkSymbols').checked = state.showSymbols;
      }
    }).then(goHome).catch(function (e) {
      show('home'); toast('IndexedDB недоступне: ' + e.message);
    });
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }
  init();
})();
