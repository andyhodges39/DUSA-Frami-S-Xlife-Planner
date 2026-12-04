/* Frami S Xlife Planner: UI */
(function () {
  'use strict';
  var C = window.FramiCatalog, E = window.FramiEngine, fmt = C.fmtFI;
  var STORE = 'frami-s-xlife-planner-v1';
  var NS = 'http://www.w3.org/2000/svg';

  var WIDTH_COLORS = { 36: '#F5C000', 30: '#ff9800', 24: '#66bb6a', 18: '#26c6da', 12: '#42a5f5', 6: '#ab47bc' };
  var FILLER_COLOR = '#a1724e', BIAS_COLOR = '#7e8fa3', IC_COLOR = '#cfd8dc', OC_COLOR = '#ffffff', PIL_COLOR = '#ff7043', UNI_COLOR = '#90caf9', CONC = '#3a4a6a';

  // ---------- state ----------
  var S = { name: 'New project', walls: [], columns: [], settings: { pressure: 1000, wind: 10, stacking: 'h' }, nextId: 1 };
  var U = {
    tab: 'structure', tool: 'wall', ortho: true, shift: false, labels: true,
    view: { s: 1.2, ox: 80, oy: 0 }, sel: null,
    chain: null, // {points:[], ids:[], ref, t, h}
    rectFirst: null, cursor: null, snapped: null, pan: null,
    ref: 'center', rref: 'outside', result: null
  };
  var undoStack = [], redoStack = [];

  var $ = function (id) { return document.getElementById(id); };
  var svg = $('plan');

  // ---------- parsing ----------
  function parseInchPart(s) {
    s = s.replace(/["”]/g, '').replace(/^-/, '').trim();
    if (!s) return 0;
    var m = s.match(/^(\d+(?:\.\d+)?)?\s*(?:(\d+)\/(\d+))?$/);
    if (!m || (!m[1] && !m[2])) return NaN;
    var v = m[1] ? parseFloat(m[1]) : 0;
    if (m[2]) v += parseInt(m[2], 10) / parseInt(m[3], 10);
    return v;
  }
  // returns inches; plain numbers use defUnit ('ft' or 'in')
  function parseLen(str, defUnit) {
    if (str == null) return NaN;
    var s = String(str).trim().replace(/[’′]/g, "'").replace(/[″“]/g, '"').replace(/''/g, '"');
    if (!s) return NaN;
    var neg = false;
    if (s[0] === '-') { neg = true; s = s.slice(1).trim(); }
    var v;
    if (s.indexOf("'") >= 0) {
      var parts = s.split("'");
      var ft = parseFloat(parts[0]);
      var inch = parseInchPart(parts.slice(1).join('').trim());
      v = ft * 12 + inch;
    } else if (/"$/.test(s)) {
      v = parseInchPart(s);
    } else if (/^\d+-\d/.test(s)) {
      var i = s.indexOf('-');
      v = parseFloat(s.slice(0, i)) * 12 + parseInchPart(s.slice(i + 1));
    } else {
      v = parseInchPart(s);
      if (defUnit === 'ft') v *= 12;
    }
    if (isNaN(v)) return NaN;
    return neg ? -v : v;
  }

  // ---------- geometry ----------
  function W2S(p) { return { x: p.x * U.view.s + U.view.ox, y: -p.y * U.view.s + U.view.oy }; }
  function S2W(x, y) { return { x: (x - U.view.ox) / U.view.s, y: -(y - U.view.oy) / U.view.s }; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  // Closed cores (S.cores) keep the walls as drawn in S.walls for the Structure tab; the Formwork tab and
  // the material list use the core's box walls in place of the pieces it took in.
  function absorbed() {
    var a = { w: {}, c: {} };
    (S.cores || []).forEach(function (k) { k.absW.forEach(function (id) { a.w[id] = 1; }); k.absC.forEach(function (id) { a.c[id] = 1; }); });
    return a;
  }
  function freeWalls() { var a = absorbed(); return S.walls.filter(function (w) { return !a.w[w.id]; }); }
  function freeCols() { var a = absorbed(); return (S.columns || []).filter(function (c) { return !a.c[c.id]; }); }
  function formWalls() { var out = freeWalls(); (S.cores || []).forEach(function (k) { out = out.concat(k.walls); }); return out; }
  // the Formwork tab and the Formwork plan tab (same, without the PDF drawing behind it)
  function isFW() { return U.tab === 'formwork' || U.tab === 'formplan'; }
  function viewWalls() { return isFW() ? formWalls() : S.walls; }
  function viewCols() { return isFW() ? freeCols() : (S.columns || []); }
  function VR() { return isFW() ? U.result : (U.resultS || U.result); }
  function coreOf(id) { return (S.cores || []).filter(function (k) { return k.absW.indexOf(id) >= 0 || k.absC.indexOf(id) >= 0 || k.walls.some(function (w) { return w.id === id; }); })[0]; }
  function wallById(id) {
    var w = S.walls.filter(function (x) { return x.id === id; })[0];
    if (w) return w;
    var k = (S.cores || []).filter(function (k) { return k.walls.some(function (x) { return x.id === id; }); })[0];
    return k && k.walls.filter(function (x) { return x.id === id; })[0];
  }
  function colById(id) { return (S.columns || []).filter(function (c) { return c.id === id; })[0]; }

  function offsetChain(points, off, closed) {
    // points: reference polyline; returns centerline vertices (same count)
    var n = points.length, segs = [];
    for (var i = 0; i < n - 1; i++) {
      var a = points[i], b = points[i + 1];
      var L = dist(a, b) || 1, d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
      var nn = { x: -d.y, y: d.x };
      segs.push({ p: { x: a.x + nn.x * off, y: a.y + nn.y * off }, d: d });
    }
    function inter(s1, s2) {
      var den = s1.d.x * s2.d.y - s1.d.y * s2.d.x;
      if (Math.abs(den) < 1e-6) return { x: s2.p.x, y: s2.p.y };
      var t = ((s2.p.x - s1.p.x) * s2.d.y - (s2.p.y - s1.p.y) * s2.d.x) / den;
      return { x: s1.p.x + s1.d.x * t, y: s1.p.y + s1.d.y * t };
    }
    var out = [];
    for (var j = 0; j < n; j++) {
      if (j === 0) out.push(closed && segs.length > 1 ? inter(segs[segs.length - 1], segs[0]) : segs[0].p);
      else if (j === n - 1) {
        if (closed && segs.length > 1) out.push(out[0]);
        else { var s = segs[j - 1], a2 = points[j - 1], b2 = points[j]; out.push({ x: s.p.x + (b2.x - a2.x), y: s.p.y + (b2.y - a2.y) }); }
      } else out.push(inter(segs[j - 1], segs[j]));
    }
    return out.map(function (p) { return { x: Math.round(p.x * 16) / 16, y: Math.round(p.y * 16) / 16 }; });
  }

  // ---------- history / persistence ----------
  function snapshot() { return JSON.stringify({ walls: S.walls, columns: S.columns || [], cores: S.cores || [], nextId: S.nextId }); }
  function pushUndo() { undoStack.push(snapshot()); if (undoStack.length > 200) undoStack.shift(); redoStack = []; }
  function restore(snap) { var o = JSON.parse(snap); S.walls = o.walls; S.columns = o.columns || []; S.cores = o.cores || []; S.nextId = o.nextId; }
  function undo() { endChain(); if (!undoStack.length) return; redoStack.push(snapshot()); restore(undoStack.pop()); U.sel = null; changed(); }
  function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); restore(redoStack.pop()); changed(); }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* ignore */ } }
  function load(obj) {
    S = { name: obj.name || 'Project', walls: obj.walls || [], columns: obj.columns || [], cores: obj.cores || [], settings: obj.settings || { pressure: 1000, wind: 10 }, nextId: obj.nextId || 1 };
    S.walls.concat(S.columns, formWalls()).forEach(function (w) { var n = parseInt(String(w.id).replace(/\D/g, ''), 10); if (n >= S.nextId) S.nextId = n + 1; });
    undoStack = []; redoStack = []; U.sel = null; U.chain = null;
    $('proj-name').value = S.name;
    if (!S.settings.stacking) S.settings.stacking = 'h';
    $('set-pressure').value = S.settings.pressure; $('set-wind').value = S.settings.wind; $('set-stack').value = S.settings.stacking; $('set-walkway').value = S.settings.walkway || 'none'; $('set-crane').value = S.settings.crane || 'hand'; $('set-colform').value = S.settings.colForm || 'oc'; $('set-corecorner').value = S.settings.coreCorner || 'ic';
    changed(); fitView();
  }

  // ---------- model changes ----------
  function changed() {
    var fw = formWalls(), fc = freeCols();
    U.result = E.compute(fw, S.settings, fc);
    U.resultS = (S.cores || []).length ? E.compute(S.walls, S.settings, S.columns || []) : U.result;
    U.groups = E.groupWalls(fw);
    save();
    renderAll();
  }
  function newWall(a, b, t, h) {
    var w = { id: 'W' + (S.nextId++), x1: a.x, y1: a.y, x2: b.x, y2: b.y, t: t, h: h };
    S.walls.push(w); return w;
  }

  // ---------- chain drawing ----------
  function readWallInputs() {
    var t = parseLen($('in-t').value, 'in'), h = parseLen($('in-h').value, 'ft');
    if (!(t > 0)) { flash('Enter a valid thickness'); return null; }
    if (!(h > 0)) { flash('Enter a valid height'); return null; }
    return { t: t, h: h };
  }
  function chainAdd(p) {
    var inp = readWallInputs(); if (!inp) return;
    if (!U.chain) {
      U.chain = { points: [p], ids: [], ref: U.ref, t: inp.t, h: inp.h };
      updateWallPanel(); renderOverlay(); return;
    }
    var last = U.chain.points[U.chain.points.length - 1];
    if (dist(last, p) < 1) return;
    pushUndo();
    U.chain.t = inp.t; U.chain.h = inp.h;
    var closed = U.chain.points.length >= 3 && dist(p, U.chain.points[0]) < 0.5;
    U.chain.points.push(closed ? { x: U.chain.points[0].x, y: U.chain.points[0].y } : p);
    rebuildChain(closed);
    if (closed) { endChain(); flash('Closed outline'); }
    changed(); updateWallPanel();
  }
  function rebuildChain(closed) {
    var c = U.chain;
    var off = c.ref === 'left' ? c.t / 2 : c.ref === 'right' ? -c.t / 2 : 0;
    var cl = offsetChain(c.points, off, closed);
    for (var i = 0; i < c.points.length - 1; i++) {
      var w = c.ids[i] ? wallById(c.ids[i]) : null;
      if (!w) { w = newWall(cl[i], cl[i + 1], c.t, c.h); c.ids[i] = w.id; }
      w.x1 = cl[i].x; w.y1 = cl[i].y; w.x2 = cl[i + 1].x; w.y2 = cl[i + 1].y;
      if (i === c.points.length - 2) { w.t = c.t; w.h = c.h; }
    }
  }
  function endChain() { if (U.chain) { U.chain = null; updateWallPanel(); renderOverlay(); } }

  function placeRect(a, b) {
    var t = parseLen($('rin-t').value, 'in'), h = parseLen($('rin-h').value, 'ft');
    if (!(t > 0 && h > 0)) { flash('Enter a valid thickness and height'); return; }
    var x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
    var off = U.rref === 'outside' ? t / 2 : U.rref === 'inside' ? -t / 2 : 0;
    x1 += off; y1 += off; x2 -= off; y2 -= off;
    if (x2 - x1 < 24 || y2 - y1 < 24) { flash('Rectangle is too small'); return; }
    pushUndo();
    var P = [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
    for (var i = 0; i < 4; i++) newWall(P[i], P[(i + 1) % 4], t, h);
    changed();
  }

  function placeColumn(p) {
    var a = parseLen($('cin-a').value, 'in'), b = parseLen($('cin-b').value, 'in'), h = parseLen($('cin-h').value, 'ft');
    if (!(a > 0 && b > 0 && h > 0)) { flash('Enter a valid column size and height'); return; }
    pushUndo();
    if (!S.columns) S.columns = [];
    var c = { id: 'C' + (S.nextId++), x: p.x, y: p.y, a: a, b: b, h: h, chamfer: $('cin-ch').checked };
    S.columns.push(c); U.sel = c.id;
    changed();
  }
  // nearest wall to a world point: {w, t (0..1 along), side (+1 face A / -1 face B), d (distance from centerline)}
  function nearestWall(p) {
    var best = null;
    S.walls.forEach(function (w) {
      var a = { x: w.x1, y: w.y1 }, b = { x: w.x2, y: w.y2 }, L = dist(a, b);
      if (L < 1) return;
      var dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
      var t = Math.max(0, Math.min(L, (p.x - a.x) * dx + (p.y - a.y) * dy));
      var q = { x: a.x + dx * t, y: a.y + dy * t }, d = dist(p, q);
      var side = ((p.x - a.x) * -dy + (p.y - a.y) * dx) >= 0 ? 1 : -1;
      if (!best || d - w.t / 2 < best.d - best.w.t / 2) best = { w: w, s: t, side: side, d: d, L: L };
    });
    return best;
  }
  function placePilaster(p) {
    var nw = nearestWall(p);
    if (!nw || nw.d - nw.w.t / 2 > 48) { flash('Click next to a wall face to add a pilaster'); return; }
    var pw = +$('pin-w').value, pd = parseLen($('pin-d').value, 'in');
    if (!(pd > 0)) { flash('Enter a valid pilaster depth'); return; }
    pushUndo();
    var w = nw.w; if (!w.pilasters) w.pilasters = [];
    var pos = Math.round(Math.max(pw / 2, Math.min(nw.L - pw / 2, nw.s)));
    w.pilasters.push({ pos: pos, side: nw.side, w: pw, d: pd });
    U.sel = w.id;
    changed();
  }

  // ---------- snapping ----------
  function snapPoint(raw, useOrtho) {
    var px = 12 / U.view.s, best = null, bd = px;
    S.walls.forEach(function (w) {
      [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }].forEach(function (p) { var d = dist(p, raw); if (d < bd) { bd = d; best = p; } });
    });
    if (U.chain) U.chain.points.forEach(function (p) { var d = dist(p, raw); if (d < bd) { bd = d; best = p; } });
    if (!best && P.doc && P.show) { var pp = pdfSnap(raw, px); if (pp) best = pp; }
    var p;
    var g = U.view.s > 6 ? 1 : U.view.s > 1.5 ? 3 : 6;
    if (best) p = { x: best.x, y: best.y, snap: true };
    else p = { x: Math.round(raw.x / g) * g, y: Math.round(raw.y / g) * g };
    if (useOrtho && U.chain && !p.snap) {
      var last = U.chain.points[U.chain.points.length - 1];
      if (Math.abs(p.x - last.x) >= Math.abs(p.y - last.y)) p.y = last.y; else p.x = last.x;
    } else if (useOrtho && U.chain && p.snap) {
      var l2 = U.chain.points[U.chain.points.length - 1];
      if (Math.abs(p.x - l2.x) > 0.01 && Math.abs(p.y - l2.y) > 0.01) {
        // keep ortho, project onto dominant axis
        if (Math.abs(p.x - l2.x) >= Math.abs(p.y - l2.y)) p = { x: p.x, y: l2.y }; else p = { x: l2.x, y: p.y };
      }
    }
    return p;
  }
  function orthoActive() { return U.ortho !== U.shift; }

  // ---------- SVG helpers ----------
  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function txt(parent, x, y, s, attrs) {
    var a = { x: x, y: y, fill: '#ccd', 'font-size': 11, 'font-family': 'Arial', 'text-anchor': 'middle', 'dominant-baseline': 'middle' };
    for (var k in attrs) a[k] = attrs[k];
    var t = el('text', a, parent); t.textContent = s; return t;
  }
  function poly(parent, pts, attrs) {
    attrs.points = pts.map(function (p) { var q = W2S(p); return q.x.toFixed(1) + ',' + q.y.toFixed(1); }).join(' ');
    return el('polygon', attrs, parent);
  }
  function readableAngle(d) { var a = Math.atan2(-d.y, d.x) * 180 / Math.PI; if (a > 90) a -= 180; if (a < -90) a += 180; return a; }

  var gGrid, gPdf, gWalls, gOver;
  function ensureGroups() {
    if (gGrid) return;
    gGrid = el('g', {}, svg); gPdf = el('g', {}, svg); gWalls = el('g', {}, svg); gOver = el('g', {}, svg);
  }

  // ---------- rendering ----------
  function renderAll() { ensureGroups(); renderGrid(); renderPdf(); renderWalls(); renderOverlay(); renderSide(); if (U.tab === 'material') renderMaterial(); renderElev(); }

  function renderGrid() {
    gGrid.innerHTML = '';
    var r = svg.getBoundingClientRect(), Wd = r.width, Ht = r.height;
    var tl = S2W(0, 0), br = S2W(Wd, Ht);
    var ft = 12, s = U.view.s;
    var minor = s * ft >= 8 ? 12 : s * 60 >= 8 ? 60 : 120;
    var major = minor * (minor === 12 ? 10 : 5);
    for (var x = Math.floor(tl.x / minor) * minor; x <= br.x; x += minor) {
      var sx = W2S({ x: x, y: 0 }).x, isM = Math.abs(x % major) < 1e-6;
      el('line', { x1: sx, y1: 0, x2: sx, y2: Ht, stroke: isM ? '#1f2c48' : '#131c30', 'stroke-width': 1 }, gGrid);
      if (isM) txt(gGrid, sx, Ht - 10, (x / 12) + "'", { fill: '#c9a227', 'font-size': 10 });
    }
    for (var y = Math.floor(br.y / minor) * minor; y <= tl.y; y += minor) {
      var sy = W2S({ x: 0, y: y }).y, isM2 = Math.abs(y % major) < 1e-6;
      el('line', { x1: 0, y1: sy, x2: Wd, y2: sy, stroke: isM2 ? '#1f2c48' : '#131c30', 'stroke-width': 1 }, gGrid);
      if (isM2) txt(gGrid, 18, sy, (y / 12) + "'", { fill: '#c9a227', 'font-size': 10 });
    }
    var o = W2S({ x: 0, y: 0 });
    el('line', { x1: o.x, y1: 0, x2: o.x, y2: Ht, stroke: '#3a4a6a', 'stroke-dasharray': '4 4' }, gGrid);
    el('line', { x1: 0, y1: o.y, x2: Wd, y2: o.y, stroke: '#3a4a6a', 'stroke-dasharray': '4 4' }, gGrid);
    el('circle', { cx: o.x, cy: o.y, r: 4, fill: '#F5C000' }, gGrid);
    $('zoom-lbl').textContent = Math.round(s * 100) + '%';
  }

  // Plan outline of a wall. At an L corner each face runs to where it meets the other wall's matching face:
  // the outer face to the outer corner, the inner face to the inner corner, so corners are square and full.
  function wallPolygon(rw) {
    var w = wallById(rw.id);
    if (!w) return null;
    var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) return null;
    var d = { x: (w.x2 - w.x1) / L, y: (w.y2 - w.y1) / L }, n = { x: -d.y, y: d.x }, h = w.t / 2;
    var inter = function (p, u, q, v) { var den = u.x * v.y - u.y * v.x; if (Math.abs(den) < 1e-9) return null; var t = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / den; return t; };
    // per end k, per side s (+1/-1): distance along the wall axis from the end point (outward positive)
    var ext = [{ 1: 0, '-1': 0 }, { 1: 0, '-1': 0 }];
    [0, 1].forEach(function (k) {
      var P = k === 0 ? { x: w.x1, y: w.y1 } : { x: w.x2, y: w.y2 }, out = k === 0 ? { x: -d.x, y: -d.y } : d;
      var o = viewWalls().filter(function (x) {
        if (x === w) return false;
        var near = function (qx, qy) { return Math.hypot(qx - P.x, qy - P.y) < 1; };
        return near(x.x1, x.y1) || near(x.x2, x.y2);
      });
      if (o.length !== 1) return;
      o = o[0];
      var oL = Math.hypot(o.x2 - o.x1, o.y2 - o.y1); if (oL < 1) return;
      var od = { x: (o.x2 - o.x1) / oL, y: (o.y2 - o.y1) / oL }, on = { x: -od.y, y: od.x };
      if (Math.abs(d.x * od.y - d.y * od.x) < 0.05) return; // straight joint
      // direction from the corner into the other wall
      var into = Math.hypot(o.x1 - P.x, o.y1 - P.y) < 1 ? od : { x: -od.x, y: -od.y };
      [1, -1].forEach(function (sd) {
        var fp = { x: P.x + n.x * sd * h, y: P.y + n.y * sd * h };
        var outer = (n.x * sd * into.x + n.y * sd * into.y) < 0;
        var ts = [1, -1].map(function (so) { return inter(fp, out, { x: P.x + on.x * so * o.t / 2, y: P.y + on.y * so * o.t / 2 }, od); }).filter(function (t) { return t != null; });
        if (ts.length === 2) ext[k][sd] = outer ? Math.max(ts[0], ts[1]) : Math.min(ts[0], ts[1]);
      });
    });
    var pt = function (k, sd) {
      var P = k === 0 ? { x: w.x1, y: w.y1 } : { x: w.x2, y: w.y2 }, out = k === 0 ? -1 : 1, e = ext[k][sd];
      return { x: P.x + d.x * out * e + n.x * sd * h, y: P.y + d.y * out * e + n.y * sd * h };
    };
    return [pt(0, 1), pt(1, 1), pt(1, -1), pt(0, -1)];
  }

  function renderWalls() {
    gWalls.innerHTML = '';
    // wall outlines go underneath all wall fills, so where walls meet at a corner only the outer edge shows
    var gWallBase = el('g', {}, gWalls);
    var res = VR(); if (!res) return;
    var fw = isFW();
    var gS = U.tab === 'concrete' ? E.groupWalls(S.walls) : null;
    res.walls.forEach(function (rw) {
      var w = wallById(rw.id); if (!w) return;
      var pg = wallPolygon(rw);
      var sel = U.sel === rw.id;
      var hasWarn = res.warnings.some(function (x) { return x.wall === rw.id; });
      if (pg) {
        poly(gWallBase, pg, { fill: 'none', stroke: hasWarn ? '#ff9800' : '#8fa3c7', 'stroke-width': 2.4, 'stroke-linejoin': 'miter', 'pointer-events': 'none' });
        poly(gWalls, pg, { fill: fw ? '#26324d' : '#3a4a6a', stroke: sel ? '#F5C000' : 'none', 'stroke-width': sel ? 2.5 : 0, 'data-wall': rw.id, class: 'wall' });
      }
      // dimension label (centerline length)
      var d = { x: (w.x2 - w.x1) / rw.L, y: (w.y2 - w.y1) / rw.L };
      var mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
      var m = W2S(mid);
      if (U.tab === 'concrete') {
        // Concrete tab: overall concrete length as a dimension line outside the wall, thickness inside it
        if (pg) concreteDim(w, pg, d, gS);
        if (w.t * U.view.s > 9) txt(gWalls, m.x, m.y, fmt(w.t), { fill: '#e3e8f2', 'font-size': 10, 'font-weight': 700, transform: 'rotate(' + readableAngle(d) + ' ' + m.x + ' ' + m.y + ')', 'pointer-events': 'none' });
      } else if (rw.L * U.view.s > 40) {
        txt(gWalls, m.x, m.y, fmt(rw.L) + (fw ? '' : '  ·  ' + fmt(w.t)), { fill: sel ? '#F5C000' : '#e3e8f2', 'font-size': 11, 'font-weight': 700, transform: 'rotate(' + readableAngle(d) + ' ' + m.x + ' ' + m.y + ')', 'pointer-events': 'none',
          stroke: '#0a1020', 'stroke-width': 3, 'paint-order': 'stroke' });
      }
      renderPilasters(w, fw);
      if (fw) renderFaces(rw);
    });
    renderColumns(fw);
    renderGroupLabels();
    if (fw) res.corners.forEach(function (c) {
      // outside corner marker at the outer corner point
      var ws = c.walls.map(wallById);
      if (!ws[0] || !ws[1]) return;
      var rws = res.walls.filter(function (r) { return c.walls.indexOf(r.id) >= 0; });
      rws.forEach(function (rw) {
        rw.faces.forEach(function (f) {
          [0, 1].forEach(function (k) {
            if (!f.oc[k]) return;
            var p = k === 0 ? f.a : f.b, D = 4.5;
            var dd = { x: (f.b.x - f.a.x) / f.len, y: (f.b.y - f.a.y) / f.len };
            var s = k === 0 ? -1 : 1;
            var q = [p, { x: p.x + f.n.x * D, y: p.y + f.n.y * D },
              { x: p.x + f.n.x * D + dd.x * s * D, y: p.y + f.n.y * D + dd.y * s * D }, { x: p.x + dd.x * s * D, y: p.y + dd.y * s * D }];
            poly(gWalls, q, { fill: OC_COLOR, stroke: '#000', 'stroke-width': 0.6 });
          });
        });
      });
    });
  }

  // dimension line on the outer side of a wall (away from the middle of its core or shearwall),
  // covering the concrete from end to end, with extension lines and the length in whole inches
  function concreteDim(w, pg, d, gS) {
    var n = { x: -d.y, y: d.x }, g = (gS || []).filter(function (q) { return q.ids.indexOf(w.id) >= 0; })[0], mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
    var side = 1;
    if (g && g.walls.length > 1) {
      var cx = 0, cy = 0;
      g.walls.forEach(function (q) { cx += (q.x1 + q.x2) / 2; cy += (q.y1 + q.y2) / 2; });
      cx /= g.walls.length; cy /= g.walls.length;
      if ((mid.x - cx) * n.x + (mid.y - cy) * n.y < 0) side = -1;
    }
    var nn = { x: n.x * side, y: n.y * side }, s0 = Infinity, s1 = -Infinity, o1 = -Infinity;
    pg.forEach(function (p) {
      var s = (p.x - w.x1) * d.x + (p.y - w.y1) * d.y, o = (p.x - w.x1) * nn.x + (p.y - w.y1) * nn.y;
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); o1 = Math.max(o1, o);
    });
    var len = s1 - s0;
    if (len * U.view.s < 30) return;
    var off = o1 + 22 / U.view.s;
    var P = function (s, o) { return W2S({ x: w.x1 + d.x * s + nn.x * o, y: w.y1 + d.y * s + nn.y * o }); };
    var a = P(s0, off), b = P(s1, off), col = '#9fb3d9';
    [[P(s0, o1 + 4 / U.view.s), P(s0, off + 6 / U.view.s)], [P(s1, o1 + 4 / U.view.s), P(s1, off + 6 / U.view.s)], [a, b]].forEach(function (l) {
      el('line', { x1: l[0].x, y1: l[0].y, x2: l[1].x, y2: l[1].y, stroke: col, 'stroke-width': 1, 'pointer-events': 'none' }, gWalls);
    });
    // 45° ticks at both ends
    var sd = W2S({ x: d.x, y: d.y }), s00 = W2S({ x: 0, y: 0 }), ux = sd.x - s00.x, uy = sd.y - s00.y, ul = Math.hypot(ux, uy) || 1;
    ux /= ul; uy /= ul;
    [a, b].forEach(function (p) {
      var tx = (ux - uy) * 4, ty = (uy + ux) * 4;
      el('line', { x1: p.x - tx, y1: p.y - ty, x2: p.x + tx, y2: p.y + ty, stroke: col, 'stroke-width': 1.6, 'pointer-events': 'none' }, gWalls);
    });
    var tm = P((s0 + s1) / 2, off + 9 / U.view.s);
    txt(gWalls, tm.x, tm.y, fmt(len), { fill: '#e3e8f2', 'font-size': 11, 'font-weight': 700, transform: 'rotate(' + readableAngle(d) + ' ' + tm.x + ' ' + tm.y + ')', 'pointer-events': 'none', stroke: '#0a1020', 'stroke-width': 3, 'paint-order': 'stroke' });
  }
  function wallFrame(w) {
    var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), d = { x: (w.x2 - w.x1) / L, y: (w.y2 - w.y1) / L };
    return { p1: { x: w.x1, y: w.y1 }, d: d, n: { x: -d.y, y: d.x }, L: L };
  }
  function rectPts(o, u, v, a0, a1, b0, b1) {
    // corners of a rectangle in the (u, v) frame anchored at o: u from a0 to a1, v from b0 to b1
    var P = function (a, b) { return { x: o.x + u.x * a + v.x * b, y: o.y + u.y * a + v.y * b }; };
    return [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)];
  }
  function renderPilasters(w, fw) {
    if (!w.pilasters || !w.pilasters.length) return;
    var F = wallFrame(w), D = 4.5;
    w.pilasters.forEach(function (pl) {
      var side = pl.side === -1 ? -1 : 1, o = { x: F.n.x * side, y: F.n.y * side };
      var base = { x: F.p1.x + F.d.x * pl.pos + o.x * w.t / 2, y: F.p1.y + F.d.y * pl.pos + o.y * w.t / 2 };
      poly(gWalls, rectPts(base, F.d, o, -pl.w / 2, pl.w / 2, -0.5, pl.d), { fill: fw ? '#26324d' : CONC, stroke: U.sel === w.id ? '#F5C000' : '#8fa3c7', 'stroke-width': 1.2, 'data-wall': w.id, class: 'wall' });
      if (!fw) return;
      var deep = Math.max(24, pl.d + 2);
      poly(gWalls, rectPts(base, F.d, o, -pl.w / 2 - D, -pl.w / 2, 0, deep), { fill: PIL_COLOR, stroke: '#0a1020', 'stroke-width': 0.8 });
      poly(gWalls, rectPts(base, F.d, o, pl.w / 2, pl.w / 2 + D, 0, deep), { fill: PIL_COLOR, stroke: '#0a1020', 'stroke-width': 0.8 });
      poly(gWalls, rectPts(base, F.d, o, -pl.w / 2, pl.w / 2, pl.d, pl.d + D), { fill: WIDTH_COLORS[pl.w] || IC_COLOR, stroke: '#0a1020', 'stroke-width': 0.8 });
      if (pl.d > 20) [-1, 1].forEach(function (k) { poly(gWalls, rectPts(base, F.d, o, k * pl.w / 2, k * (pl.w / 2 + D), pl.d, pl.d + D), { fill: OC_COLOR, stroke: '#000', 'stroke-width': 0.6 }); });
    });
  }
  function groupOf(id) { return (U.groups || []).filter(function (g) { return g.ids.indexOf(id) >= 0; })[0]; }
  function renderGroupLabels() {
    // Structure tab: a closed core shows its box as a dashed outline around the walls as drawn
    if (U.tab === 'structure') (S.cores || []).forEach(function (k) {
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      k.walls.forEach(function (w) {
        var hz = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1);
        x0 = Math.min(x0, w.x1 - (hz ? 0 : w.t / 2), w.x2 - (hz ? 0 : w.t / 2)); x1 = Math.max(x1, w.x1 + (hz ? 0 : w.t / 2), w.x2 + (hz ? 0 : w.t / 2));
        y0 = Math.min(y0, w.y1 - (hz ? w.t / 2 : 0), w.y2 - (hz ? w.t / 2 : 0)); y1 = Math.max(y1, w.y1 + (hz ? w.t / 2 : 0), w.y2 + (hz ? w.t / 2 : 0));
      });
      var a = W2S({ x: x0, y: y1 }), b = W2S({ x: x1, y: y0 });
      el('rect', { x: a.x - 3, y: a.y - 3, width: b.x - a.x + 6, height: b.y - a.y + 6, fill: 'none', stroke: '#4fc3f7', 'stroke-dasharray': '6 4', 'stroke-width': 1.2, 'pointer-events': 'none' }, gWalls);
    });
    (U.groups || []).forEach(function (g) {
      var x0 = Infinity, y1 = -Infinity, x1 = -Infinity;
      g.walls.forEach(function (w) { x0 = Math.min(x0, w.x1, w.x2); x1 = Math.max(x1, w.x1, w.x2); y1 = Math.max(y1, w.y1 + w.t / 2, w.y2 + w.t / 2); });
      var m = W2S({ x: (x0 + x1) / 2, y: y1 });
      txt(gWalls, m.x, m.y - (U.tab === 'concrete' ? 52 : 30), g.name, { fill: g.kind === 'core' ? '#4fc3f7' : g.kind === 'foundation' ? '#ffb74d' : '#a5d6a7', 'font-size': 12, 'font-weight': 800, 'letter-spacing': 1, 'pointer-events': 'none', stroke: '#0a1020', 'stroke-width': 3, 'paint-order': 'stroke' });
    });
  }
  function renderColumns(fw) {
    var res = VR();
    viewCols().forEach(function (c) {
      var rc = res && res.columns.filter(function (x) { return x.id === c.id; })[0];
      var sel = U.sel === c.id, X = { x: 1, y: 0 }, Y = { x: 0, y: 1 }, a = c.a / 2, b = c.b / 2, D = 4.5;
      var bad = rc && !rc.method;
      poly(gWalls, rectPts(c, X, Y, -a, a, -b, b), { fill: fw ? '#26324d' : CONC, stroke: sel ? '#F5C000' : bad ? '#ff9800' : '#8fa3c7', 'stroke-width': sel ? 2.5 : 1.2, class: 'wall' });
      if (fw && rc && rc.method) {
        if (rc.method === '29A') {
          var pc = function (pt) { return pt.filler ? FILLER_COLOR : WIDTH_COLORS[pt.w] || IC_COLOR; };
          var s0 = -a;
          rc.sides.a.forEach(function (pt) {
            poly(gWalls, rectPts(c, X, Y, s0, s0 + pt.w, -b - D, -b), { fill: pc(pt), stroke: '#0a1020', 'stroke-width': 0.8 });
            poly(gWalls, rectPts(c, X, Y, s0, s0 + pt.w, b, b + D), { fill: pc(pt), stroke: '#0a1020', 'stroke-width': 0.8 });
            s0 += pt.w;
          });
          s0 = -b;
          rc.sides.b.forEach(function (pt) {
            poly(gWalls, rectPts(c, X, Y, -a - D, -a, s0, s0 + pt.w), { fill: pc(pt), stroke: '#0a1020', 'stroke-width': 0.8 });
            poly(gWalls, rectPts(c, X, Y, a, a + D, s0, s0 + pt.w), { fill: pc(pt), stroke: '#0a1020', 'stroke-width': 0.8 });
            s0 += pt.w;
          });
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (k) { poly(gWalls, rectPts(c, X, Y, k[0] * a, k[0] * (a + D), k[1] * b, k[1] * (b + D)), { fill: OC_COLOR, stroke: '#000', 'stroke-width': 0.6 }); });
        } else {
          // pinwheel of four universal panels
          [[-a - D, a, -b - D, -b], [a, a + D, -b - D, b], [-a, a + D, b, b + D], [-a - D, -a, -b, b + D]].forEach(function (r) {
            poly(gWalls, rectPts(c, X, Y, r[0], r[1], r[2], r[3]), { fill: UNI_COLOR, stroke: '#0a1020', 'stroke-width': 0.8 });
          });
        }
      }
      var m = W2S(c);
      txt(gWalls, m.x, m.y - (b + 10) * U.view.s - 6, c.id + ' · ' + fmt(c.a) + ' x ' + fmt(c.b) + (fw && rc && rc.method ? ' · ' + (rc.method === '29A' ? 'panels + OC' : 'universal') : ''), { fill: sel ? '#F5C000' : '#e3e8f2', 'font-size': 10, 'font-weight': 700, 'pointer-events': 'none', stroke: '#0a1020', 'stroke-width': 3, 'paint-order': 'stroke' });
    });
  }

  // plumbing geometry for drawing (A005 details 4-5A): struts at about 60°, attached at about 2/3 of the form height,
  // pipe braces near the top; the horizontal reach is what shows in plan
  function braceGeom(rw) {
    var H = rw.stack.reduce(function (a, b) { return a + b; }, 0);
    var sAt = rw.bracing && rw.bracing.single ? Math.min(H, Math.max(24, H * 0.85)) : Math.min(H - 12, Math.max(36, H * 0.6));
    var pAt = Math.max(sAt, H - 18);
    return { H: H, sAt: sAt, sReach: Math.max(30, sAt * 0.577), pAt: pAt, pReach: pAt * 0.577 };
  }
  function renderPlumbingPlan(rw) {
    var D = 4.5;
    var drawOn = function (f, x, reach, col) {
      var dd = { x: (f.b.x - f.a.x) / f.len, y: (f.b.y - f.a.y) / f.len };
      var p0 = { x: f.a.x + dd.x * x + f.n.x * D, y: f.a.y + dd.y * x + f.n.y * D };
      var p1 = { x: p0.x + f.n.x * reach, y: p0.y + f.n.y * reach };
      var a = W2S(p0), b = W2S(p1);
      el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: col, 'stroke-width': 2.2, 'stroke-linecap': 'round', 'pointer-events': 'none' }, gWalls);
      var sz = Math.max(3, 4 * U.view.s);
      el('rect', { x: b.x - sz / 2, y: b.y - sz / 2, width: sz, height: sz, fill: col, stroke: '#0a1020', 'stroke-width': 0.6, 'pointer-events': 'none' }, gWalls);
    };
    if (rw.walkway) rw.walkway.faces.forEach(function (wf) {
      var f = rw.faces[wf.face]; if (!f) return;
      var dd = { x: (f.b.x - f.a.x) / f.len, y: (f.b.y - f.a.y) / f.len };
      // platform 2'-0" wide outside the panels, with a bracket 60 at each position
      poly(gWalls, rectPts(f.a, dd, f.n, 0, f.len, D, D + 24), { fill: 'rgba(139,195,74,.18)', stroke: '#8bc34a', 'stroke-width': 1, 'stroke-dasharray': '4 3', 'pointer-events': 'none' });
      wf.pos.forEach(function (x) {
        poly(gWalls, rectPts(f.a, dd, f.n, x - 1.5, x + 1.5, D, D + 24), { fill: '#8bc34a', stroke: '#0a1020', 'stroke-width': 0.5, 'pointer-events': 'none' });
      });
    });
    if (rw.bracing && rw.bracing.struts) {
      var f = rw.faces[rw.bracing.face]; if (!f) return;
      var g = braceGeom(rw);
      rw.bracing.struts.forEach(function (x) { drawOn(f, x, g.sReach, '#ff8a3d'); });
      (rw.bracing.pipePos || []).forEach(function (x) { drawOn(f, Math.min(f.len, x + 8), g.pReach, '#ce93d8'); });
    }
  }

  function renderFaces(rw) {
    var D = 4.5; // panel depth drawn (in)
    renderPlumbingPlan(rw);
    (rw.bulkheads || []).forEach(function (bk) {
      // bulkhead panel across the open end, just outside it
      var c0 = { x: bk.p.x - bk.n.x * bk.w / 2, y: bk.p.y - bk.n.y * bk.w / 2 }, c1 = { x: bk.p.x + bk.n.x * bk.w / 2, y: bk.p.y + bk.n.y * bk.w / 2 };
      poly(gWalls, [c0, c1, { x: c1.x + bk.d.x * D, y: c1.y + bk.d.y * D }, { x: c0.x + bk.d.x * D, y: c0.y + bk.d.y * D }], { fill: FILLER_COLOR, stroke: '#e3e8f2', 'stroke-width': 1.2 });
      var q = W2S({ x: bk.p.x + bk.d.x * (D + 8 / U.view.s * 1.5), y: bk.p.y + bk.d.y * (D + 8 / U.view.s * 1.5) });
      if (U.labels) txt(gWalls, q.x, q.y, 'Bulkhead', { fill: '#ccd', 'font-size': 9, 'pointer-events': 'none' });
    });
    rw.faces.forEach(function (f) {
      var dd = { x: (f.b.x - f.a.x) / f.len, y: (f.b.y - f.a.y) / f.len };
      f.items.forEach(function (it) {
        if (it.type === 'gap' || it.type === 'oc' || it.type === 'bulk' || it.type === 'pil' || !(it.w > 0)) return;
        var p0 = { x: f.a.x + dd.x * it.x, y: f.a.y + dd.y * it.x };
        var p1 = { x: p0.x + dd.x * it.w, y: p0.y + dd.y * it.w };
        var pts = [p0, p1, { x: p1.x + f.n.x * D, y: p1.y + f.n.y * D }, { x: p0.x + f.n.x * D, y: p0.y + f.n.y * D }];
        var col = it.type === 'panel' ? WIDTH_COLORS[it.w] : it.kind === 'bias' ? BIAS_COLOR : it.type === 'filler' ? FILLER_COLOR : IC_COLOR;
        poly(gWalls, pts, { fill: col, stroke: '#0a1020', 'stroke-width': 0.8, 'data-wall': rw.id, class: 'wall' });
        if (it.type === 'ic' && (it.kind === 'ic' || it.kind === 'bias') && !it.tee) {
          // the corner square where the two inside faces meet: an Xlife inside corner fills it as an L,
          // a Framax bias-cut corner I (12" legs) closes it with its 45° stripping joint (drawn as the diagonal)
          var atStart = it.x < 0.01, atEnd = Math.abs(it.x + it.w - f.len) < 0.01;
          if (atStart || atEnd) {
            var q0 = atStart ? f.a : f.b, sgnd = atStart ? -1 : 1;
            var q1 = { x: q0.x + dd.x * sgnd * D, y: q0.y + dd.y * sgnd * D };
            var sq = [q0, q1, { x: q1.x + f.n.x * D, y: q1.y + f.n.y * D }, { x: q0.x + f.n.x * D, y: q0.y + f.n.y * D }];
            if (it.kind === 'bias') {
              var e0 = { x: q0.x + f.n.x * D, y: q0.y + f.n.y * D };
              poly(gWalls, [q0, e0, q1], { fill: BIAS_COLOR, stroke: '#0a1020', 'stroke-width': 0.8, 'pointer-events': 'none' });
              var A2 = W2S(e0), B2 = W2S(q1);
              el('line', { x1: A2.x, y1: A2.y, x2: B2.x, y2: B2.y, stroke: '#F5C000', 'stroke-width': 1.4, 'pointer-events': 'none' }, gWalls);
            } else poly(gWalls, sq, { fill: IC_COLOR, stroke: '#0a1020', 'stroke-width': 0.8, 'pointer-events': 'none' });
          }
        }
        if (U.labels && it.type === 'panel' && it.w * U.view.s > 18) {
          var c = { x: (p0.x + p1.x) / 2 + f.n.x * (D + 7 / U.view.s * 1.6), y: (p0.y + p1.y) / 2 + f.n.y * (D + 7 / U.view.s * 1.6) };
          var sc = W2S(c);
          txt(gWalls, sc.x, sc.y, it.w >= 12 ? fmt(it.w).replace('-0"', '') : '6"', { fill: '#ccd', 'font-size': 9, transform: 'rotate(' + readableAngle(dd) + ' ' + sc.x + ' ' + sc.y + ')', 'pointer-events': 'none' });
        }
      });
    });
  }

  function renderOverlay() {
    if (!gOver) return;
    gOver.innerHTML = '';
    var c = U.snapped;
    if (U.tab !== 'structure') { $('hint').textContent = ''; return; }
    if (U.tool === 'wall') {
      if (U.chain) {
        var pts = U.chain.points;
        for (var i = 0; i < pts.length - 1; i++) { /* already walls */ }
        var last = pts[pts.length - 1], ls = W2S(last);
        el('circle', { cx: ls.x, cy: ls.y, r: 4, fill: '#F5C000' }, gOver);
        if (c) {
          var cs = W2S(c);
          el('line', { x1: ls.x, y1: ls.y, x2: cs.x, y2: cs.y, stroke: '#F5C000', 'stroke-width': 2, 'stroke-dasharray': '6 4' }, gOver);
          var L = dist(last, c);
          txt(gOver, (ls.x + cs.x) / 2, (ls.y + cs.y) / 2 - 14, fmt(L), { fill: '#F5C000', 'font-size': 13, 'font-weight': 700, stroke: '#0a1020', 'stroke-width': 3, 'paint-order': 'stroke' });
        }
        $('hint').textContent = 'Click the next point or type a length + Enter · Esc / double-click to finish · Shift toggles ortho';
      } else {
        $('hint').textContent = 'Click to start a wall (or enter X/Y in the panel)';
      }
    } else if (U.tool === 'pdf') {
      if (P.calib) {
        var cp = P.calibPts.slice(); if (cp.length === 1 && c) cp.push(c);
        cp.forEach(function (q) { var sq = W2S(q); el('circle', { cx: sq.x, cy: sq.y, r: 5, fill: 'none', stroke: '#4fc3f7', 'stroke-width': 2 }, gOver); });
        if (cp.length === 2) {
          var s1 = W2S(cp[0]), s2 = W2S(cp[1]);
          el('line', { x1: s1.x, y1: s1.y, x2: s2.x, y2: s2.y, stroke: '#4fc3f7', 'stroke-width': 2 }, gOver);
          txt(gOver, (s1.x + s2.x) / 2, (s1.y + s2.y) / 2 - 14, fmt(dist(cp[0], cp[1])), { fill: '#4fc3f7', 'font-size': 13, 'font-weight': 700, stroke: '#0a1020', 'stroke-width': 3, 'paint-order': 'stroke' });
        }
        $('hint').textContent = P.calibPts.length < 2 ? 'Calibrate: click ' + (P.calibPts.length ? 'the second' : 'the first') + ' point of a known distance (snaps to line ends)' : 'Enter the real distance in the panel and press Apply';
      } else $('hint').textContent = P.doc ? 'Check the scale, then press Detect walls · drag to pan · wheel to zoom' : 'Load a PDF drawing to use as underlay';
    } else if (U.tool === 'core') {
      var cc = U.cursor;
      if (U.rectFirst && cc) {
        var ka = W2S(U.rectFirst), kb = W2S(cc);
        el('rect', { x: Math.min(ka.x, kb.x), y: Math.min(ka.y, kb.y), width: Math.abs(ka.x - kb.x), height: Math.abs(ka.y - kb.y), fill: 'rgba(79,195,247,.08)', stroke: '#4fc3f7', 'stroke-dasharray': '6 4' }, gOver);
        $('hint').textContent = 'Click the opposite corner: everything inside becomes one core formed as a closed box';
      } else $('hint').textContent = 'Core box: click two corners of a rectangle around a core (walls, stubs and gaps)';
    } else if (U.tool === 'rect') {
      if (U.rectFirst && c) {
        var a = W2S(U.rectFirst), b = W2S(c);
        el('rect', { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y), fill: 'rgba(245,192,0,.08)', stroke: '#F5C000', 'stroke-dasharray': '6 4' }, gOver);
        txt(gOver, (a.x + b.x) / 2, Math.min(a.y, b.y) - 12, fmt(Math.abs(c.x - U.rectFirst.x)) + ' × ' + fmt(Math.abs(c.y - U.rectFirst.y)), { fill: '#F5C000', 'font-size': 13, 'font-weight': 700 });
        $('hint').textContent = 'Click the opposite corner';
      } else $('hint').textContent = 'Click the first corner, or enter dimensions in the panel';
    } else if (U.tool === 'column') {
      if (c) {
        var ca = parseLen($('cin-a').value, 'in') || 18, cb = parseLen($('cin-b').value, 'in') || 18;
        var q0 = W2S({ x: c.x - ca / 2, y: c.y + cb / 2 });
        el('rect', { x: q0.x, y: q0.y, width: ca * U.view.s, height: cb * U.view.s, fill: 'rgba(245,192,0,.12)', stroke: '#F5C000', 'stroke-dasharray': '4 3' }, gOver);
      }
      $('hint').textContent = 'Click to place the column center · set size and height in the panel';
    } else if (U.tool === 'pilaster') {
      $('hint').textContent = 'Click on the side of a wall where the pilaster projects';
    } else {
      $('hint').textContent = U.sel ? (colById(U.sel) ? 'Edit the column on the right · Del deletes it' : 'Edit the wall on the right · Del deletes it') : 'Click a wall or column to select it · drag to pan · wheel to zoom';
    }
    if (c && (U.tool === 'wall' || U.tool === 'rect' || U.tool === 'column')) {
      var p = W2S(c);
      el('circle', { cx: p.x, cy: p.y, r: c.snap ? 6 : 3, fill: 'none', stroke: c.snap ? '#4caf50' : '#F5C000', 'stroke-width': 2 }, gOver);
    }
  }

  function renderSide() {
    var r = U.result, st = r.stats;
    $('st-walls').textContent = st.walls + (st.columns ? ' + ' + st.columns + ' col.' : '');
    $('st-len').textContent = fmt(st.wallLength);
    $('st-corners').textContent = st.corners + (st.tees ? ' + ' + st.tees + ' T' : '');
    $('st-area').textContent = Math.round(st.formArea).toLocaleString('en-US') + ' sq ft';
    $('st-panels').textContent = st.panels;
    $('st-weight').textContent = Math.round(st.weight).toLocaleString('en-US') + ' lbs';
    $('st-warn').textContent = r.warnings.length;
    $('st-warn').className = r.warnings.length ? 'w1' : 'w0';
    var wl = $('warn-list'); wl.innerHTML = '';
    if (!r.warnings.length) wl.innerHTML = '<div class="muted small">None</div>';
    var seen = {};
    r.warnings.forEach(function (w) {
      var k = w.wall + w.msg; if (seen[k]) return; seen[k] = 1;
      var d = document.createElement('div'); d.className = 'warn';
      d.textContent = (w.wall ? w.wall + ': ' : '') + w.msg;
      d.onclick = function () { if (w.wall) { U.sel = w.wall; renderAll(); } };
      wl.appendChild(d);
    });
    // legend
    var lg = $('legend'); lg.innerHTML = '';
    C.PANEL_WIDTHS.forEach(function (w) {
      var ok = w <= st.maxPanelWidth;
      lg.insertAdjacentHTML('beforeend', '<div class="lg"' + (ok ? '' : ' style="opacity:.35"') + '><i style="background:' + WIDTH_COLORS[w] + '"></i>' + fmt(w) + (ok ? '' : ' (not allowed at this pressure)') + '</div>');
    });
    lg.insertAdjacentHTML('beforeend', '<div class="lg"><i style="background:' + FILLER_COLOR + '"></i>Filler block (timber)</div><div class="lg"><i style="background:' + BIAS_COLOR + '"></i>Bias-cut corner I (Framax S)</div><div class="lg"><i style="background:' + IC_COLOR + '"></i>Inside corner</div><div class="lg"><i style="background:' + OC_COLOR + '"></i>Outside corner</div><div class="lg"><i style="background:#ff8a3d;height:3px"></i>Strut (S), shoe at the end</div><div class="lg"><i style="background:#ce93d8;height:3px"></i>Pipe brace (P)</div><div class="lg"><i style="background:#8bc34a"></i>Walkway bracket 60 + 2\'-0" platform</div>');
    // selection
    var w = U.sel && wallById(U.sel);
    // a wall not shown in this tab (a closed core's piece on Formwork, or its box on Structure) has no card here
    var rw = w && VR().walls.filter(function (x) { return x.id === w.id; })[0];
    if (!rw) w = null;
    $('card-sel').classList.toggle('hidden', !w);
    renderColumnCard();
    if (w) {
      var ae = document.activeElement;
      if (ae !== $('sel-len')) $('sel-len').value = fmt(rw.L);
      if (ae !== $('sel-t')) $('sel-t').value = fmt(w.t).replace('"', '');
      if (ae !== $('sel-h')) $('sel-h').value = fmt(w.h);
      $('card-sel').querySelector('.card-hdr').textContent = 'SELECTED WALL · ' + w.id;
      if (ae !== $('sel-formed')) $('sel-formed').value = w.formed || 'both';
      var grp = groupOf(w.id) || E.groupWalls(S.walls).filter(function (q) { return q.ids.indexOf(w.id) >= 0; })[0];
      var single = grp && grp.ids.length === 1 && columnLike(w), alike = isolatedColumnWalls().length;
      $('sel-tocol').classList.toggle('hidden', !single);
      var core = coreOf(w.id);
      var boxed = !!core || (grp && grp.walls.length === 4 && grp.walls.every(function (x) { return x.coreBox; }));
      $('sel-reopen').classList.toggle('hidden', !core);
      if (core) $('sel-group').textContent = (isFW() ? 'Box wall of a closed core' : 'Part of a closed core: formed as a box (see the Formwork tab)');
      $('sel-closecore').classList.toggle('hidden', !grp || !!boxed || grp.kind === 'foundation');
      $('sel-closeall').classList.toggle('hidden', !grp || !!boxed);
      $('sel-tocol-all').classList.toggle('hidden', !single || alike < 2);
      $('sel-tocol-all').textContent = '▣ Convert all ' + alike + ' short single walls to columns';
      if (grp && ae !== $('sel-cat')) {
        $('sel-cat').value = grp.cat || 'auto';
        $('sel-cat').options[0].textContent = 'Auto: ' + (grp.auto === 'core' ? 'core' : grp.auto === 'foundation' ? 'foundation walls' : 'shearwall');
        $('sel-group').textContent = grp.name + ' · walls ' + grp.ids.join(', ');
      }
      renderWallExtras(w, rw);
      $('sel-info').innerHTML = rw.stack ? ('Panel stack: ' + stackLabel(rw) + (rw.bracing ? (rw.bracing.single ? '<br>Bracing: ' + rw.bracing.count + ' × ' + rw.bracing.label : '<br>Bracing (A005): ' + rw.bracing.count + ' × ' + rw.bracing.label.split(' + ')[0] + ' @ ' + fmt(rw.bracing.influence) + ' max o/c') + (rw.bracing.pipes ? ', ' + rw.bracing.pipes + ' × pipe brace 22\'-40\' @ ' + fmt(rw.bracing.pipeInfluence) : '') : '') + (rw.walkway ? '<br>Walkway (A004): bracket 60 @ ' + fmt(rw.walkway.spacing) + ' o/c, ' + rw.walkway.faces.reduce(function (a, f) { return a + f.pos.length; }, 0) + ' brackets' : '') + (rw.gangs ? '<br>Crane gangs (A022): ' + rw.gangs.count + ' gangs, max ' + fmt(rw.gangs.maxW) + ' wide' : '') + '<br>Ties: ' + rw.ties + (rw.bulkheads && rw.bulkheads.length ? '<br>Bulkheads: ' + rw.bulkheads.length + ' × lumber + ' + (rw.bulkheads[0].method === 'walings' ? 'universal walings' : 'stop-end waler ties') : '')) : '';
      if (rw.overlaps && rw.overlaps.length) $('sel-info').insertAdjacentHTML('beforeend', '<br>Overlap ends (A018): ' + rw.overlaps.length + ', ' + rw.overlaps[0].rows.map(function (r) { return r.ties; }).reduce(function (x, y) { return x + y; }, 0) + ' extra ties each, water seal by others');
      if (rw.formed && rw.formed !== 'both' && rw.bracing) $('sel-info').insertAdjacentHTML('beforeend', '<br>Single-sided (A023): no form ties, ' + rw.bracing.clips + ' bracing clips, ends by others');
    }
  }

  function renderWallExtras(w, rw) {
    var ends = $('sel-ends');
    var ae = document.activeElement;
    if (ends.contains(ae) || $('sel-pils').contains(ae)) return; // don't rebuild while typing
    var wr = VR().walls.filter(function (x) { return x.id === w.id; })[0];
    var freeEnds = [0, 1].filter(function (k) { return (wr.bulkheads || []).concat(wr.overlaps || []).some(function (x) { return x.end === k; }); });
    var mode = w.endMode || ['bulk', 'bulk'];
    ends.innerHTML = (w.formed && w.formed !== 'both') || !freeEnds.length ? '' : '<div class="pil-hdr">OPEN ENDS</div>' + freeEnds.map(function (k) {
      return '<label class="prop">' + (k === 0 ? 'Start' : 'End') + '<select class="sel" data-end="' + k + '"><option value="bulk">Bulkhead (A016)</option><option value="overlap"' + (mode[k] === 'overlap' ? ' selected' : '') + '>Overlap existing wall (A018)</option></select></label>';
    }).join('');
    ends.querySelectorAll('select[data-end]').forEach(function (sl) {
      sl.onchange = function () { pushUndo(); var m = (w.endMode || ['bulk', 'bulk']).slice(); m[+sl.dataset.end] = sl.value; w.endMode = m; changed(); };
    });
    var pils = w.pilasters || [];
    var h = '<div class="pil-hdr">PILASTERS (A013)<button class="tbtn mini" id="pil-add">+ Add</button></div>';
    h += pils.length ? '<div class="muted small">Face · center from start · width · depth</div>' : '<div class="muted small">None. Use + Add or the Pilaster tool.</div>';
    pils.forEach(function (pl, i) {
      h += '<div class="pil-row" data-i="' + i + '"><select class="sel" data-k="side"><option value="1">A</option><option value="-1"' + (pl.side === -1 ? ' selected' : '') + '>B</option></select>' +
        '<input data-k="pos" value="' + esc(fmt(pl.pos)) + '" title="Center, measured from the wall start">' +
        '<select class="sel" data-k="w">' + [12, 18, 24].map(function (x) { return '<option value="' + x + '"' + (pl.w === x ? ' selected' : '') + '>' + fmt(x) + '</option>'; }).join('') + '</select>' +
        '<input data-k="d" value="' + esc(fmt(pl.d)) + '" title="Depth">' +
        '<button class="tbtn mini" data-k="del" title="Remove">✕</button></div>';
    });
    $('sel-pils').innerHTML = h;
    $('pil-add').onclick = function () {
      pushUndo(); if (!w.pilasters) w.pilasters = [];
      w.pilasters.push({ pos: Math.round(wr.L / 2), side: 1, w: 24, d: 12 }); changed();
    };
    $('sel-pils').querySelectorAll('.pil-row').forEach(function (row) {
      var pl = w.pilasters[+row.dataset.i];
      row.querySelectorAll('[data-k]').forEach(function (inp) {
        var k = inp.dataset.k;
        if (k === 'del') { inp.onclick = function () { pushUndo(); w.pilasters.splice(+row.dataset.i, 1); changed(); }; return; }
        var apply = function () {
          var v = k === 'side' || k === 'w' ? +inp.value : parseLen(inp.value, k === 'pos' ? 'ft' : 'in');
          if (!(k === 'side' ? v : v > 0) || v === pl[k]) { renderSide(); return; }
          pushUndo(); pl[k] = v; inp.blur(); changed();
        };
        inp.onchange = apply;
        inp.onkeydown = function (e) { if (e.key === 'Enter') apply(); };
      });
    });
  }
  function sideTxt(parts) { return parts.map(function (p) { return fmt(p.w) + (p.filler ? ' filler block' : ' panel'); }).join(' + ') + ' + 2 outside corners'; }
  function renderColumnCard() {
    var c = U.sel && colById(U.sel);
    $('card-col').classList.toggle('hidden', !c);
    if (!c) return;
    var rc = VR().columns.filter(function (x) { return x.id === c.id; })[0];
    var ae = document.activeElement;
    $('card-col').querySelector('.card-hdr').textContent = 'SELECTED COLUMN · ' + c.id;
    if (ae !== $('col-a')) $('col-a').value = fmt(c.a).replace('"', '');
    if (ae !== $('col-b')) $('col-b').value = fmt(c.b).replace('"', '');
    if (ae !== $('col-h')) $('col-h').value = fmt(c.h);
    $('col-ch').checked = !!c.chamfer;
    if (ae !== $('col-form')) $('col-form').value = c.form || 'auto';
    $('col-info').innerHTML = rc && rc.method ? ((rc.method === '29A' ? 'Xlife panels + Frami S outside corners (A020 29A)<br>Side X: ' + sideTxt(rc.sides.a) + '<br>Side Y: ' + sideTxt(rc.sides.b) : '4 Xlife universal panels, pinwheel (A020 29)') +
      '<br>Panel stack: ' + rc.rows.map(fmt).join(' + ') + '<br>Bracing: ' + (rc.bracing || '—') + '<br>Concrete pressure up to 1,650 psf') : 'Not covered by A020: see warnings.';
  }
  function applyColProp(key, id, unit) {
    var c = colById(U.sel); if (!c) return;
    var v = parseLen($(id).value, unit);
    if (!(v > 0) || Math.abs(v - c[key]) < 0.001) { renderSide(); return; }
    pushUndo(); c[key] = v; changed();
  }

  // ---------- System Standards sheets ----------
  var sheetIdx = 0;
  function renderSheets() {
    var g = $('sheet-grid');
    if (g.childElementCount || !window.FramiSheets) return;
    var tagTxt = { auto: 'In the planner', part: 'Partly', ref: 'Reference' };
    window.FramiSheets.forEach(function (sh, i) {
      var d = document.createElement('div');
      d.className = 'sheet-card';
      d.innerHTML = '<img loading="lazy" src="sheets/' + sh.no + '-t.jpg" alt="' + sh.no + '"><div class="sc-body"><div class="sc-title"><span class="sc-no">' + sh.no + '</span>' + esc(sh.title) +
        '<span class="tag ' + sh.status + '">' + tagTxt[sh.status] + '</span></div>' + esc(sh.note) + '</div>';
      d.onclick = function () { openSheet(i); };
      g.appendChild(d);
    });
  }
  function openSheet(i) {
    var list = window.FramiSheets; sheetIdx = (i + list.length) % list.length;
    var sh = list[sheetIdx];
    $('sheet-title').textContent = sh.no + ' · ' + sh.title;
    $('sheet-img').src = 'sheets/' + sh.no + '.jpg'; $('sheet-img').classList.remove('zoom');
    $('sheet-note').textContent = sh.note;
    $('sheet-view').classList.add('show');
  }

  function stackLabel(rw) {
    return rw.stack.map(function (h, i) { return fmt(h) + (rw.orient[i] === 'h' ? ' horizontal' : ''); }).join(' + ');
  }

  // ---------- elevation ----------
  function renderElev() {
    var box = $('elev');
    var rc = isFW() && U.sel && U.result.columns.filter(function (x) { return x.id === U.sel; })[0];
    if (rc) { renderColElev(rc); return; }
    var rw = isFW() && U.sel && U.result.walls.filter(function (x) { return x.id === U.sel; })[0];
    if (!rw || !rw.stack) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var es = $('elev-svg'); es.innerHTML = '';
    var r = es.getBoundingClientRect(), Wd = r.width || 800, Ht = r.height || 250;
    var stackH = rw.stack.reduce(function (a, b) { return a + b; }, 0);
    var maxLen = Math.max.apply(null, rw.faces.map(function (f) { return f.len; }));
    var gap = 34, left = 70;
    var bks = rw.bulkheads || [], BW = 44, BG = 70; // bulkheads drawn at a fixed width, beside face A
    var wsrc = wallById(rw.id), pils = (wsrc && wsrc.pilasters) || [];
    var pilOn = function (fi) { var side = rw.faces[fi].side; return pils.filter(function (pl) { return (pl.side === -1 ? -1 : 1) === side; }); };
    var slots = Math.max.apply(null, rw.faces.map(function (f, fi) { return pilOn(fi).length + (fi === 0 ? bks.length : 0); }).concat([0]));
    var hasSec = !!((rw.bracing && rw.bracing.struts) || rw.walkway), secIn = hasSec ? stackH * 0.62 + rw.t + 60 : 0;
    var sc = Math.min((Wd - left - 20 - slots * (BW + BG) - (hasSec ? 60 : 0)) / (maxLen + secIn), (Ht - 2 * gap - 24) / (2 * stackH));
    // pilaster rows: same stack as the wall, one 3' pilaster panel for the horizontal bands
    var pilRows = [];
    rw.stack.forEach(function (hh, row) { if (rw.orient[row] === 'h') { if (row > 0 && rw.orient[row - 1] === 'h') return; hh = 36; } pilRows.push(hh); });
    $('elev-title').textContent = 'ELEVATION · ' + rw.id;
    $('elev-info').textContent = 'Length ' + fmt(rw.L) + ' · thickness ' + fmt(rw.t) + ' · pour height ' + fmt(rw.h) + ' · stack ' + stackLabel(rw);
    rw.faces.forEach(function (f, fi) {
      var top = gap + fi * (stackH * sc + gap);
      var base = top + stackH * sc;
      txt(es, 8, top - 12, 'Face ' + f.name + (f.side === 1 ? ' (left of wall direction)' : ' (right of wall direction)') + ' · ' + fmt(f.len) + (rw.formed && rw.formed !== 'both' ? ' · single-sided (A023), no form ties' : ''), { 'text-anchor': 'start', fill: '#F5C000', 'font-size': 11, 'font-weight': 700 });
      // pour height line
      var ph = base - rw.h * sc;
      el('line', { x1: left - 6, y1: ph, x2: left + f.len * sc + 6, y2: ph, stroke: '#4fc3f7', 'stroke-dasharray': '5 3' }, es);
      var y = base;
      rw.stack.forEach(function (hh, row) {
        var y0 = y - hh * sc, band = rw.orient[row] === 'h';
        txt(es, left - 10, (y + y0) / 2, fmt(hh) + (band ? ' ↔' : ''), { 'text-anchor': 'end', fill: band ? '#4fc3f7' : '#9aa6bf', 'font-size': 10 });
        f.rows[row].forEach(function (it) {
          if (it.type === 'gap' || it.type === 'oc' || it.type === 'bulk' || !(it.w > 0)) return;
          var x0 = left + it.x * sc, wpx = it.w * sc;
          var col = it.type === 'panel' ? WIDTH_COLORS[it.w] : it.type === 'hpanel' ? WIDTH_COLORS[it.b] : it.kind === 'bias' ? BIAS_COLOR : it.type === 'filler' ? FILLER_COLOR : it.type === 'pil' ? PIL_COLOR : IC_COLOR;
          // upright pieces inside a band are 3' panels; corners in a band are 3' corners
          var ph = band && it.type !== 'hpanel' && it.type !== 'filler' ? Math.max(hh, 36) : hh;
          if (band && it.type === 'filler' && it.cont) { el('rect', { x: x0, y: y0, width: Math.max(wpx, 1), height: hh * sc + 1, fill: col, stroke: 'none' }, es); return; }
          el('rect', { x: x0, y: y - ph * sc, width: Math.max(wpx, 1), height: ph * sc, fill: col, stroke: '#0a1020', 'stroke-width': 1 }, es);
          if (it.type === 'hpanel') el('line', { x1: x0 + 4, y1: (y + y0) / 2 + 7, x2: x0 + wpx - 4, y2: (y + y0) / 2 + 7, stroke: 'rgba(10,16,32,.45)', 'stroke-width': 1 }, es);
          if (wpx > 22 && hh * sc > 9) {
            var lab = it.type === 'panel' ? fmt(it.w) : it.type === 'hpanel' ? fmt(it.b) + ' x ' + fmt(it.w) + ' ↔' : it.type === 'ic' ? (it.kind === 'hi' ? 'HI' : it.kind === 'bias' ? 'BC' : 'IC') : it.type === 'pil' ? 'PIL' : fmt(it.w);
            if (it.type === 'hpanel' && wpx < 70) lab = fmt(it.w) + ' ↔';
            txt(es, x0 + wpx / 2, (y + y0) / 2, lab, { fill: '#0a1020', 'font-size': hh * sc < 14 ? 8 : 10, 'font-weight': 700 });
          }
        });
        [0, 1].forEach(function (k) {
          if (!f.oc[k]) return;
          var xx = k === 0 ? left - 4 : left + f.len * sc;
          el('rect', { x: xx, y: y0, width: 4, height: hh * sc, fill: OC_COLOR, stroke: '#0a1020' }, es);
        });
        y = y0;
      });
      // plumbing accessories (A005): S = strut, P = pipe brace, at the base of the braced face
      if (rw.bracing && rw.bracing.face === fi) {
        rw.bracing.struts.forEach(function (px) { var xx = left + px * sc; el('path', { d: 'M' + (xx - 5) + ',' + (base + 9) + 'L' + xx + ',' + (base + 1) + 'L' + (xx + 5) + ',' + (base + 9) + 'Z', fill: '#ff8a3d', stroke: '#0a1020', 'stroke-width': 0.6 }, es); txt(es, xx, base + 16, 'S', { fill: '#ff8a3d', 'font-size': 8, 'font-weight': 700 }); });
        rw.bracing.pipePos.forEach(function (px) { var xx = left + px * sc + 8; el('path', { d: 'M' + (xx - 5) + ',' + (base + 9) + 'L' + xx + ',' + (base + 1) + 'L' + (xx + 5) + ',' + (base + 9) + 'Z', fill: '#ce93d8', stroke: '#0a1020', 'stroke-width': 0.6 }, es); txt(es, xx, base + 16, 'P', { fill: '#ce93d8', 'font-size': 8, 'font-weight': 700 }); });
      }
      // walkway brackets (A004) along the top of the face
      (rw.walkway ? rw.walkway.faces : []).forEach(function (wf) {
        if (wf.face !== fi) return;
        var yt = base - stackH * sc;
        el('line', { x1: left, y1: yt - 3, x2: left + f.len * sc, y2: yt - 3, stroke: '#8bc34a', 'stroke-width': 2 }, es);
        wf.pos.forEach(function (px) { var xx = left + px * sc; el('rect', { x: xx - 2, y: yt - 7, width: 4, height: 8, fill: '#8bc34a', stroke: '#0a1020', 'stroke-width': 0.5 }, es); });
      });
      if (fi === 0 && hasSec) renderSection(es, rw, left + maxLen * sc + BG / 2 + slots * (BW + BG) + 40, top, base, sc);
      // pilasters on this face (A013): front view of the front panel between the two pilaster panels
      pilOn(fi).forEach(function (pl, pi) {
        var PW = BW + 16, bx = left + maxLen * sc + BG / 2 + (pi + (fi === 0 ? bks.length : 0)) * (BW + BG), by = base;
        txt(es, bx + PW / 2 - 8, top - 12, 'Pilaster ' + fmt(pl.w) + ' x ' + fmt(pl.d), { fill: '#F5C000', 'font-size': 11, 'font-weight': 700 });
        var nb = 0;
        pilRows.forEach(function (ph) {
          var y0 = by - ph * sc;
          el('rect', { x: bx - 8, y: y0, width: 8, height: ph * sc, fill: PIL_COLOR, stroke: '#0a1020', 'stroke-width': 0.8 }, es);
          el('rect', { x: bx + PW - 16, y: y0, width: 8, height: ph * sc, fill: PIL_COLOR, stroke: '#0a1020', 'stroke-width': 0.8 }, es);
          el('rect', { x: bx, y: y0, width: PW - 16, height: ph * sc, fill: WIDTH_COLORS[pl.w] || IC_COLOR, stroke: '#0a1020', 'stroke-width': 1 }, es);
          if (ph * sc > 14) txt(es, bx + (PW - 16) / 2, y0 + ph * sc / 2, fmt(pl.w), { fill: '#0a1020', 'font-size': 9, 'font-weight': 700 });
          if (pl.d <= 20) {
            var k = { 36: 2, 48: 2, 72: 3, 108: 4 }[ph] || 2; nb += 2 * k;
            for (var i = 0; i < k; i++) {
              var yy = y0 + ph * sc * (i + 1) / (k + 1);
              el('circle', { cx: bx - 4, cy: yy, r: 2.2, fill: '#e3e8f2', stroke: '#0a1020', 'stroke-width': 0.5 }, es);
              el('circle', { cx: bx + PW - 12, cy: yy, r: 2.2, fill: '#e3e8f2', stroke: '#0a1020', 'stroke-width': 0.5 }, es);
            }
          }
          by = y0;
        });
        txt(es, bx + PW / 2 - 8, base + 12, pl.d <= 20 ? nb + ' fixing bolts (A013)' : '+ 2 outside corners (21C)', { fill: '#9aa6bf', 'font-size': 9 });
      });
      if (fi !== 0) return;
      // bulkheads (stop ends): panel across the wall end with its stop-end waler ties
      bks.forEach(function (bk, bi) {
        var bx = left + maxLen * sc + BG / 2 + bi * (BW + BG), by = base;
        txt(es, bx + BW / 2, top - 12, 'Bulkhead · ' + (bk.end === 0 ? 'start' : 'end'), { fill: '#F5C000', 'font-size': 11, 'font-weight': 700 });
        bk.rows.forEach(function (r) {
          var y0 = by - r.h * sc;
          el('rect', { x: bx, y: y0, width: BW, height: r.h * sc, fill: FILLER_COLOR, stroke: '#0a1020', 'stroke-width': 1 }, es);
          if (r.h * sc > 20) txt(es, bx + BW / 2, y0 + 10, 'Lumber', { fill: '#0a1020', 'font-size': 9, 'font-weight': 700 });
          for (var wi = 0; wi < (r.walings || 0); wi++) {
            var wy = y0 + r.h * sc * (wi + 1) / (r.walings + 1);
            el('rect', { x: bx - 10, y: wy - 3, width: BW + 20, height: 6, fill: '#42a5f5', stroke: '#0a1020', 'stroke-width': 0.6 }, es);
          }
          for (var i = 0; i < r.ties; i++) {
            var ty = y0 + r.h * sc * (i + 1) / (r.ties + 1);
            el('rect', { x: bx - 7, y: ty - 2, width: BW + 14, height: 4, fill: '#e3e8f2', stroke: '#0a1020', 'stroke-width': 0.6 }, es);
          }
          by = y0;
        });
        var nt = bk.rows.reduce(function (a, r) { return a + r.ties; }, 0), nw = bk.rows.reduce(function (a, r) { return a + (r.walings || 0); }, 0);
        txt(es, bx + BW / 2, base + 12, bk.method === 'walings' ? nw + ' walings (A016)' : nt + ' stop-end ties', { fill: '#9aa6bf', 'font-size': 9 });
      });
    });
  }

  // wall section through the braced face: form, strut, pipe brace and walkway bracket (A004, A005)
  function renderSection(es, rw, x0, top, base, sc) {
    var g = braceGeom(rw), H = g.H, bf = rw.bracing ? rw.bracing.face : (rw.walkway ? rw.walkway.faces[0].face : 0);
    var wx = x0, fx = wx + rw.t * sc; // concrete, then the form face
    txt(es, x0 - 20, base + 16, 'Section · Face ' + (rw.faces[bf] ? rw.faces[bf].name : 'A'), { 'text-anchor': 'start', fill: '#F5C000', 'font-size': 11, 'font-weight': 700 });
    el('line', { x1: x0 - 20, y1: base, x2: fx + (g.pReach + 40) * sc, y2: base, stroke: '#6b7a99', 'stroke-width': 1.5 }, es);
    el('rect', { x: wx, y: base - rw.h * sc, width: rw.t * sc, height: rw.h * sc, fill: '#3a4a6a', stroke: '#8fa3c7', 'stroke-width': 0.8 }, es);
    var single = rw.formed && rw.formed !== 'both';
    if (!single) el('rect', { x: wx - 4.5 * sc, y: base - H * sc, width: 4.5 * sc, height: H * sc, fill: '#F5C000', stroke: '#0a1020', 'stroke-width': 0.6 }, es);
    el('rect', { x: fx, y: base - H * sc, width: 4.5 * sc, height: H * sc, fill: '#F5C000', stroke: '#0a1020', 'stroke-width': 0.6 }, es);
    var px = fx + 4.5 * sc;
    var brace = function (at, reach, col, lab, row) {
      var y = base - at * sc, xe = px + reach * sc;
      el('line', { x1: px, y1: y, x2: xe, y2: base, stroke: col, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, es);
      el('rect', { x: xe - 3, y: base - 4, width: 6, height: 4, fill: col, stroke: '#0a1020', 'stroke-width': 0.5 }, es);
      txt(es, px + Math.max(g.sReach, rw.bracing.pipes ? g.pReach : 0) * sc + 8, base - 4 - row * 11, lab, { 'text-anchor': 'start', fill: col, 'font-size': 9, 'font-weight': 700 });
    };
    if (rw.bracing && rw.bracing.struts) {
      brace(g.sAt, g.sReach, '#ff8a3d', rw.bracing.label.split(' + ')[0].replace(/ \(A0\d\d.*$/, ''), 0);
      if (rw.bracing.pipes) brace(g.pAt, g.pReach, '#ce93d8', 'Pipe brace 22\'-40\'', 1);
      el('rect', { x: px, y: base - 3, width: 4, height: 3, fill: '#e3e8f2' }, es); // bracing clip at the foot
    }
    if (rw.walkway && rw.walkway.faces.some(function (w) { return w.face === bf; })) {
      var yt = base - H * sc, arm = 24 * sc, post = 43 * sc;
      el('line', { x1: px, y1: yt + 30 * sc, x2: px + arm, y2: yt + 4 * sc, stroke: '#8bc34a', 'stroke-width': 1.5 }, es); // bracket diagonal
      el('rect', { x: px, y: yt + 2 * sc, width: arm, height: 3 * sc, fill: '#c8a165', stroke: '#0a1020', 'stroke-width': 0.4 }, es); // planks
      el('line', { x1: px + arm, y1: yt + 4 * sc, x2: px + arm, y2: yt - post, stroke: '#8bc34a', 'stroke-width': 1.5 }, es); // post
      [post, post / 2].forEach(function (hh) { el('line', { x1: px, y1: yt - hh, x2: px + arm, y2: yt - hh, stroke: '#c8a165', 'stroke-width': 1.5 }, es); });
      txt(es, px + arm + 6, yt + 2, 'Bracket 60 · 2\'-0" platform', { 'text-anchor': 'start', fill: '#8bc34a', 'font-size': 9, 'font-weight': 700 });
    }
  }

  // column elevation (A020): the X side and the Y side, row by row
  function renderColElev(rc) {
    var box = $('elev'); box.classList.remove('hidden');
    var es = $('elev-svg'); es.innerHTML = '';
    var r = es.getBoundingClientRect(), Wd = r.width || 800, Ht = r.height || 250;
    $('elev-title').textContent = 'ELEVATION · ' + rc.id;
    if (!rc.method) { $('elev-info').textContent = 'Not covered by A020: see warnings.'; return; }
    var H = rc.rows.reduce(function (a, b) { return a + b; }, 0), uni = rc.method === '29';
    $('elev-info').textContent = fmt(rc.a) + ' x ' + fmt(rc.b) + ' · pour height ' + fmt(rc.h) + ' · ' + (uni ? '4 universal panels (A020 29)' : 'Xlife panels + outside corners (A020 29A)') + ' · bracing: ' + (rc.bracing || '—');
    var top = 34, left = 70, D = 4.5;
    var sideW = function (s) { return uni ? 36 : s + 2 * D; };
    var sc = Math.min((Wd - left - 140) / (sideW(rc.a) + sideW(rc.b) + 60), (Ht - top - 40) / H);
    var x = left;
    [['Side X', rc.a, rc.sides ? rc.sides.a : []], ['Side Y', rc.b, rc.sides ? rc.sides.b : []]].forEach(function (sd) {
      var s = sd[1], base = top + H * sc, y = base;
      txt(es, x, top - 14, sd[0] + ' · ' + fmt(s), { 'text-anchor': 'start', fill: '#F5C000', 'font-size': 11, 'font-weight': 700 });
      var ph = base - rc.h * sc;
      el('line', { x1: x - 6, y1: ph, x2: x + sideW(s) * sc + 6, y2: ph, stroke: '#4fc3f7', 'stroke-dasharray': '5 3' }, es);
      rc.rows.forEach(function (hh) {
        var y0 = y - hh * sc;
        if (x === left) txt(es, left - 10, (y + y0) / 2, fmt(hh), { 'text-anchor': 'end', fill: '#9aa6bf', 'font-size': 10 });
        if (uni) {
          // universal panel 3'-0" wide: the column side plus the overhang that closes the next side (pinwheel)
          el('rect', { x: x, y: y0, width: 36 * sc, height: hh * sc, fill: UNI_COLOR, stroke: '#0a1020', 'stroke-width': 1 }, es);
          el('rect', { x: x + (36 - s - D) * sc, y: y0, width: s * sc, height: hh * sc, fill: 'rgba(10,16,32,.12)', stroke: 'none' }, es);
          if (hh * sc > 12) txt(es, x + 18 * sc, (y + y0) / 2, 'U 3\' x ' + fmt(hh), { fill: '#0a1020', 'font-size': 10, 'font-weight': 700 });
        } else {
          el('rect', { x: x, y: y0, width: D * sc, height: hh * sc, fill: OC_COLOR, stroke: '#0a1020' }, es);
          var px = x + D * sc;
          sd[2].forEach(function (pt) {
            el('rect', { x: px, y: y0, width: pt.w * sc, height: hh * sc, fill: pt.filler ? FILLER_COLOR : WIDTH_COLORS[pt.w] || IC_COLOR, stroke: '#0a1020', 'stroke-width': 1 }, es);
            if (hh * sc > 12 && pt.w * sc > 22) txt(es, px + pt.w * sc / 2, (y + y0) / 2, fmt(pt.w), { fill: '#0a1020', 'font-size': 10, 'font-weight': 700 });
            px += pt.w * sc;
          });
          el('rect', { x: x + (D + s) * sc, y: y0, width: D * sc, height: hh * sc, fill: OC_COLOR, stroke: '#0a1020' }, es);
        }
        y = y0;
      });
      txt(es, x + sideW(s) * sc / 2, base + 14, uni ? 'pinwheel, bolted on the 2" grid' : 'outside corners both ends', { fill: '#9aa6bf', 'font-size': 9 });
      x += sideW(s) * sc + 80;
    });
  }

  // ---------- material ----------
  function bomGroups(rows) {
    var groups = [['Panels (A003)', /^panel_/], ['Corners and T-walls (A011, A014, A015)', /^(ic|oc|hi|ha)_/], ['Bias-cut corners I and shaft accessories (A021)', /^bc_/], ['Filler blocks, job-built by others (A008)', /^fb_/], ['Connectors and walings (A007, A010)', /^(wedge|clamp|adjclamp|clip|waling|fxwaling|ws10|fixbolt)/], ['Bulkheads and overlaps (A016, A017, A018)', /^(stopend|lb_|seal)/], ['Pilasters and columns (A013, A020)', /^(pil_|upanel_|triledge)/],
      ['Form ties (A007)', /^(tt|superplate)/], ['Plumbing accessories (A005, A006)', /^(adjstrut|strut|propshoe|pipe|speed|bracinghead|bracingclip|anchor|coil)/],
      ['Working platform (A004)', /^(bracket60|handrailclamp|wk_)/], ['Crane handling (A022)', /^(liftinghook|chain4)/]];
    var out = groups.map(function (g) { return { name: g[0], rows: rows.filter(function (r) { return g[1].test(r.key); }) }; });
    // anything not in a group above still shows, never silently dropped
    out.push({ name: 'Other items', rows: rows.filter(function (r) { return !groups.some(function (g) { return g[1].test(r.key); }); }) });
    return out.filter(function (g) { return g.rows.length; });
  }
  // material sections: cores, shearwalls, columns (or each structure separately, or the project total)
  // columns with the same size, height, forming method and chamfer share one set of formwork
  function columnTypes() {
    var types = [], map = {};
    freeCols().forEach(function (c) {
      var form = c.form && c.form !== 'auto' ? c.form : (S.settings.colForm || 'oc');
      var d = [c.a, c.b].sort(function (x, y) { return x - y; });
      var key = [d[0], d[1], c.h, form, !!c.chamfer].join('|');
      if (!map[key]) { map[key] = { name: 'CT' + (types.length + 1), rep: c, cols: [] }; types.push(map[key]); }
      map[key].cols.push(c);
    });
    return types;
  }
  function matSections() {
    var FW = formWalls(), mode = U.matView || 'cat', out = [], groups = U.groups || E.groupWalls(FW), cols = freeCols();
    var wallsOf = function (gs) { var ids = {}; gs.forEach(function (g) { g.ids.forEach(function (id) { ids[id] = 1; }); }); return FW.filter(function (w) { return ids[w.id]; }); };
    var sec = function (name, note, walls, columns) {
      if (!walls.length && !columns.length) return;
      var r = E.compute(walls, S.settings, columns);
      out.push({ name: name, note: note, r: r, rows: E.bomRows(r.bom) });
    };
    var reuse = U.colReuse !== false, types = columnTypes();
    var colSet = reuse ? types.map(function (t) { return t.rep; }) : cols;
    var colNote = reuse ? 'one set per column type: ' + types.map(function (t) { return t.name + ' ' + fmt(t.rep.a) + ' x ' + fmt(t.rep.b) + ' x ' + fmt(t.rep.h) + ' (' + t.cols.length + ' col.)'; }).join(' · ')
      : cols.map(function (c) { return c.id + ' ' + fmt(c.a) + ' x ' + fmt(c.b); }).join(' · ');
    if (mode === 'total') {
      var rt = reuse && cols.length ? E.compute(FW, S.settings, colSet) : U.result;
      out.push({ name: 'Project total', note: reuse && cols.length ? 'columns: ' + colNote : '', r: rt, rows: E.bomRows(rt.bom) }); return out;
    }
    var cores = groups.filter(function (g) { return g.kind === 'core'; }), shears = groups.filter(function (g) { return g.kind === 'shear'; }), founds = groups.filter(function (g) { return g.kind === 'foundation'; });
    if (mode === 'each') {
      cores.concat(founds, shears).forEach(function (g) { sec(g.name, 'walls ' + g.ids.join(', '), wallsOf([g]), []); });
    } else {
      sec('Cores', cores.map(function (g) { return g.name + ' (' + g.ids.join(', ') + ')'; }).join(' · '), wallsOf(cores), []);
      sec('Foundation walls', founds.map(function (g) { return g.name + ' (' + fmt(g.length) + ', walls ' + g.ids.join(', ') + ')'; }).join(' · '), wallsOf(founds), []);
      sec('Shearwalls', shears.map(function (g) { return g.name + ' (' + g.ids.join(', ') + ')'; }).join(' · '), wallsOf(shears), []);
    }
    // one section per column size (column type): one set of formwork reused on all columns of the type,
    // or a set for every column when reuse is off
    types.forEach(function (t) {
      var r0 = t.rep, n = t.cols.length;
      sec('Columns ' + t.name + ': ' + fmt(r0.a) + ' x ' + fmt(r0.b) + ' x ' + fmt(r0.h),
        n + ' column' + (n > 1 ? 's' : '') + ' (' + t.cols.slice(0, 12).map(function (c) { return c.id; }).join(', ') + (n > 12 ? ', … ' + (n - 12) + ' more' : '') + ')' + (reuse && n > 1 ? ' · one set, reused on each' : ''),
        [], reuse ? [r0] : t.cols);
    });
    return out;
  }
  function renderMaterial() {
    var r = U.result;
    var pc = C.PRESSURE_CLASSES.filter(function (p) { return p.psf === S.settings.pressure; })[0];
    $('mat-sub').textContent = S.name + ' · ' + new Date().toLocaleDateString('en-US') + ' · concrete pressure ' + pc.psf + ' psf · wind ' + S.settings.wind + ' psf · ' + r.stats.walls + ' walls, ' + (r.stats.columns || 0) + ' columns, ' + Math.round(r.stats.formArea).toLocaleString('en-US') + ' sq ft formwork';
    $('mat-view').value = U.matView || 'cat';
    $('mat-reuse').checked = U.colReuse !== false;
    var types = columnTypes(), ct = $('col-table').querySelector('tbody');
    $('col-sched').classList.toggle('hidden', !types.length);
    ct.innerHTML = types.map(function (t) {
      var rc = r.columns.filter(function (x) { return x.id === t.rep.id; })[0];
      var how = !rc || !rc.method ? 'not covered (see warnings)' : rc.method === '29A' ? 'Panels + outside corners' : 'Universal panels';
      return '<tr><td><b>' + t.name + '</b></td><td>' + fmt(t.rep.a) + ' x ' + fmt(t.rep.b) + '</td><td>' + fmt(t.rep.h) + '</td><td>' + how + (t.rep.chamfer ? ', chamfer' : '') + '</td><td class="r"><b>' + t.cols.length + '</b></td><td>' + t.cols.map(function (c) { return c.id; }).join(', ') + '</td></tr>';
    }).join('') + (types.length ? '<tr class="sub"><td colspan="4">Total columns</td><td class="r">' + freeCols().length + '</td><td></td></tr>' : '');
    var tb = $('mat-table').querySelector('tbody'); tb.innerHTML = '';
    var total = 0, secs = matSections();
    secs.forEach(function (sc) {
      var st = 0;
      if (secs.length > 1 || sc.name !== 'Project total') tb.insertAdjacentHTML('beforeend', '<tr class="sec"><td colspan="5">' + esc(sc.name) + '<span>' + Math.round(sc.r.stats.formArea).toLocaleString('en-US') + ' sq ft' + (sc.note ? ' · ' + esc(sc.note) : '') + '</span></td></tr>');
      bomGroups(sc.rows).forEach(function (g) {
        tb.insertAdjacentHTML('beforeend', '<tr class="grp"><td colspan="5">' + g.name + '</td></tr>');
        g.rows.forEach(function (x) {
          st += x.total;
          tb.insertAdjacentHTML('beforeend', '<tr><td>' + x.qty + '</td><td>' + (x.art || '—') + '</td><td>' + esc(x.name) + '</td><td class="r">' + (x.lbs ? x.lbs.toFixed(2) : '—') + '</td><td class="r">' + (x.lbs ? Math.round(x.total).toLocaleString('en-US') : '—') + '</td></tr>');
        });
      });
      if (secs.length > 1) tb.insertAdjacentHTML('beforeend', '<tr class="sub"><td colspan="4">' + esc(sc.name) + ' weight</td><td class="r">' + Math.round(st).toLocaleString('en-US') + ' lbs</td></tr>');
      total += st;
    });
    if (!secs.length) tb.innerHTML = '<tr><td colspan="5" class="muted">Draw walls in the Structure tab to get a material list.</td></tr>';
    $('mat-table').querySelector('tfoot').innerHTML = '<tr><td colspan="4">Total weight' + (secs.length > 1 ? ' (all sections)' : '') + '</td><td class="r">' + Math.round(total).toLocaleString('en-US') + ' lbs</td></tr>';
    var wb = $('wall-table').querySelector('tbody'); wb.innerHTML = '';
    r.walls.forEach(function (w) {
      var f = function (face) { return face ? fmt(face.len) + ' · ' + face.items.filter(function (i) { return i.type === 'panel'; }).length + ' panels' : ''; };
      var g = groupOf(w.id);
      wb.insertAdjacentHTML('beforeend', '<tr><td>' + w.id + '</td><td>' + (g ? g.name : '') + '</td><td>' + fmt(w.L) + '</td><td>' + fmt(w.t) + '</td><td>' + fmt(w.h) + '</td><td>' + (w.stack ? stackLabel(w) : '—') +
        '</td><td>' + f(w.faces[0]) + '</td><td>' + f(w.faces[1]) + '</td><td>' + (w.ties || 0) + '</td><td>' + (w.bracing ? w.bracing.count + ' × ' + w.bracing.label : '') + '</td></tr>');
    });
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function csvExport() {
    var q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; };
    var lines = [[q('Frami S Xlife material list'), q(S.name)].join(','), [q('Concrete pressure'), q(S.settings.pressure + ' psf'), q('Wind'), q(S.settings.wind + ' psf')].join(','), ''];
    var tot = 0, secs = matSections();
    secs.forEach(function (sc) {
      var st = 0;
      lines.push([q(sc.name), q(sc.note || '')].join(','));
      lines.push(['Qty', 'Article #', 'Description', 'Unit weight [lbs]', 'Total weight [lbs]'].map(q).join(','));
      sc.rows.forEach(function (x) { st += x.total; lines.push([x.qty, q(x.art), q(x.name), x.lbs.toFixed(2), x.total.toFixed(1)].join(',')); });
      lines.push(['', '', q(sc.name + ' total'), '', st.toFixed(1)].join(','), '');
      tot += st;
    });
    if (secs.length > 1) lines.push(['', '', q('Total, all sections'), '', tot.toFixed(1)].join(','));
    var types = columnTypes();
    if (types.length) {
      lines.push('', q('Column schedule'), ['Type', 'Size', 'Pour height', 'Count', 'Columns'].map(q).join(','));
      types.forEach(function (t) { lines.push([q(t.name), q(fmt(t.rep.a) + ' x ' + fmt(t.rep.b)), q(fmt(t.rep.h)), t.cols.length, q(t.cols.map(function (c) { return c.id; }).join(', '))].join(',')); });
      lines.push([q('Total columns'), '', '', freeCols().length, ''].join(','));
    }
    download((S.name || 'project').replace(/[^\w\- ]+/g, '') + ' - material list.csv', '\ufeff' + lines.join('\r\n'), 'text/csv');
  }
  function download(name, content, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- view ----------
  function fitView() {
    var r = svg.getBoundingClientRect();
    if (!S.walls.length) { U.view.s = Math.min(r.width, r.height) / (60 * 12) * 0.9 || 1; U.view.ox = 60; U.view.oy = r.height - 50; renderAll(); return; }
    var xs = [], ys = [];
    S.walls.forEach(function (w) { xs.push(w.x1, w.x2); ys.push(w.y1, w.y2); });
    (S.columns || []).forEach(function (c) { xs.push(c.x - c.a, c.x + c.a); ys.push(c.y - c.b, c.y + c.b); });
    var x0 = Math.min.apply(null, xs) - 48, x1 = Math.max.apply(null, xs) + 48, y0 = Math.min.apply(null, ys) - 48, y1 = Math.max.apply(null, ys) + 48;
    var s = Math.min((r.width - 80) / (x1 - x0), (r.height - 80) / (y1 - y0));
    U.view.s = Math.max(0.05, Math.min(s, 20));
    U.view.ox = r.width / 2 - (x0 + x1) / 2 * U.view.s;
    U.view.oy = r.height / 2 + (y0 + y1) / 2 * U.view.s;
    renderAll();
  }
  function zoomAt(f, sx, sy) {
    var r = svg.getBoundingClientRect();
    if (sx == null) { sx = r.width / 2; sy = r.height / 2; }
    var w = S2W(sx, sy);
    U.view.s = Math.max(0.05, Math.min(U.view.s * f, 30));
    U.view.ox = sx - w.x * U.view.s; U.view.oy = sy + w.y * U.view.s;
    renderAll();
  }

  // ---------- PDF import ----------
  var P = { doc: null, name: '', page: 1, R: 48, vw: 0, vh: 0, img: null, segs: [], show: true, op: 0.5, hash: null, calib: false, calibPts: [] };
  function loadScript(src) {
    return new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = function () { rej(new Error('Could not load ' + src)); }; document.head.appendChild(sc); });
  }
  var pdfLibReady = null;
  function pdfLib() {
    if (!pdfLibReady) {
      // the worker script runs on the main thread, so no Web Worker is needed (works from file:// too)
      pdfLibReady = loadScript('lib/pdf.worker.min.js').then(function () { return loadScript('lib/pdf.min.js'); }).then(function () {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
        return window.pdfjsLib;
      });
    }
    return pdfLibReady;
  }
  function pdfK() { return P.R / 72; } // world inches per PDF point
  function pdfToWorld(x, y) { var k = pdfK(); return { x: x * k, y: (P.vh - y) * k }; }
  function pdfStatus(msg, err) { var e = $('pdf-status'); e.textContent = msg || ''; e.className = 'small' + (err ? ' err' : ''); }

  function loadPdfFile(file) {
    pdfStatus('Loading…');
    var rd = new FileReader();
    rd.onload = function () {
      pdfLib().then(function (lib) {
        return lib.getDocument({ data: new Uint8Array(rd.result), isEvalSupported: false }).promise;
      }).then(function (doc) {
        P.doc = doc; P.name = file.name;
        var sel = $('pdf-page'); sel.innerHTML = '';
        for (var i = 1; i <= doc.numPages; i++) sel.insertAdjacentHTML('beforeend', '<option value="' + i + '">' + i + ' of ' + doc.numPages + '</option>');
        $('pdf-name').textContent = file.name;
        $('pdf-ctrls').classList.remove('hidden');
        return loadPdfPage(1);
      }).catch(function (e) { pdfStatus('Could not open this PDF: ' + e.message, true); });
    };
    rd.readAsArrayBuffer(file);
  }

  function loadPdfPage(n) {
    P.page = n; P.scaleNote = '';
    pdfStatus('Reading page ' + n + '…');
    var lib = window.pdfjsLib;
    return P.doc.getPage(n).then(function (page) {
      var vp = page.getViewport({ scale: 1 });
      P.vw = vp.width; P.vh = vp.height;
      var rs = Math.min(4, 4096 / Math.max(vp.width, vp.height));
      var rvp = page.getViewport({ scale: rs });
      var cv = document.createElement('canvas'); cv.width = Math.round(rvp.width); cv.height = Math.round(rvp.height);
      var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      var render = page.render({ canvasContext: ctx, viewport: rvp }).promise.then(function () {
        return new Promise(function (res) { cv.toBlob(function (b) { if (P.img) URL.revokeObjectURL(P.img); P.img = URL.createObjectURL(b); res(); }); });
      });
      var lines = page.getOperatorList().then(function (ol) { P.segs = extractSegments(lib, ol, vp); });
      var text = page.getTextContent().then(function (tc) { detectScaleText(tc.items.map(function (i) { return i.str; }).join(' ')); }).catch(function () {});
      return Promise.all([render, lines, text]);
    }).then(function () {
      rebuildPdfHash();
      // grey fills in the title block (logos, stamps) don't count: a sheet whose walls are drawn as plain
      // line pairs then reads its walls from the lines
      var inDwg = drawingArea(), fillIn = function (f) { return f.rings.every(function (r) { return r.every(function (q) { return inDwg(q[0], q[1]); }); }); };
      P.fills = (P.fills || []).filter(fillIn); P.colFills = (P.colFills || []).filter(fillIn);
      $('pdf-fill').checked = !!(P.fills && P.fills.length);
      $('pdf-fill-row').classList.toggle('dis', !(P.fills && P.fills.length));
      pdfStatus(P.segs.length ? P.segs.length.toLocaleString('en-US') + ' line segments' + (P.fills && P.fills.length ? ' and ' + P.fills.length.toLocaleString('en-US') + ' grey-filled areas' : '') + ' found on this page.' + (P.scaleNote ? ' ' + P.scaleNote : ' Check the scale.') : 'No vector lines on this page (scanned drawing?). You can still trace walls over it.', !P.segs.length);
      fitPdf();
    });
  }

  function extractSegments(lib, ol, vp) {
    var O = lib.OPS, Ut = lib.Util, ctm = [1, 0, 0, 1, 0, 0], stack = [], out = [];
    // filled areas (CAD poché): each fill keeps its rings and its fill colour, so walls can be read from the grey fill
    var fills = [], rings = [], fillRGB = [0, 0, 0], cstack = [], strokeRGB = [0, 0, 0], lw = 1, lwScale = 1, hatch = [], dots = [], outl = [];
    var greyRGB = function (c) { var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]); return mx - mn <= 16 && mx >= 70 && mx <= 240; };
    var toRGB = function (a) {
      if (!a) return null;
      if (typeof a[0] === 'string') { var h = a[0].replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
      return [a[0], a[1], a[2]];
    };
    var FILLS = [O.fill, O.eoFill, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke];
    for (var i = 0; i < ol.fnArray.length; i++) {
      var fn = ol.fnArray[i], args = ol.argsArray[i];
      if (fn === O.setFillRGBColor) fillRGB = toRGB(args) || fillRGB;
      else if (fn === O.setFillGray) fillRGB = [args[0] * 255, args[0] * 255, args[0] * 255];
      else if (fn === O.setFillCMYKColor) fillRGB = [255 * (1 - args[0]) * (1 - args[3]), 255 * (1 - args[1]) * (1 - args[3]), 255 * (1 - args[2]) * (1 - args[3])];
      else if (fn === O.setStrokeRGBColor) strokeRGB = toRGB(args) || strokeRGB;
      else if (fn === O.setStrokeGray) strokeRGB = [args[0] * 255, args[0] * 255, args[0] * 255];
      else if (fn === O.setStrokeCMYKColor) strokeRGB = [255 * (1 - args[0]) * (1 - args[3]), 255 * (1 - args[1]) * (1 - args[3]), 255 * (1 - args[2]) * (1 - args[3])];
      else if (fn === O.setLineWidth) lw = args[0];
      else if ((fn === O.stroke || fn === O.closeStroke) && rings.length && lw * lwScale < 2 && greyRGB(strokeRGB)) {
        // grey hatch lines (concrete poché drawn as close parallel strokes): kept to be painted into areas below
        rings.forEach(function (r) {
          if (r.curved || r.length < 2) return;
          var len = 0; for (var k = 1; k < r.length; k++) len += Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1]);
          if (len > 2) hatch.push({ pts: r, w: Math.max(lw * lwScale, 0.3), rgb: strokeRGB.slice() });
          else if (len < 0.5) dots.push(r[0]);
        });
        rings = [];
      }
      else if ((fn === O.stroke || fn === O.closeStroke) && rings.length && Math.max(strokeRGB[0], strokeRGB[1], strokeRGB[2]) < 70) {
        // dark outlined rectangles: column outlines when filled with concrete stipple (checked below)
        rings.forEach(function (r) {
          var pts = r.slice(); if (pts.length === 5 && Math.hypot(pts[4][0] - pts[0][0], pts[4][1] - pts[0][1]) < 0.1) pts.pop();
          if (pts.length !== 4 || r.curved || !(r.closed || fn === O.closeStroke || r.length === 5 || r.length === 4)) return;
          var xs = pts.map(function (q) { return q[0]; }), ys = pts.map(function (q) { return q[1]; });
          var bx = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
          var axis = pts.every(function (q, k) { var n = pts[(k + 1) % 4]; return Math.abs(q[0] - n[0]) < 0.1 || Math.abs(q[1] - n[1]) < 0.1; });
          if (axis && bx[2] - bx[0] > 1 && bx[3] - bx[1] > 1) outl.push(bx);
        });
        rings = [];
      }
      else if ((fn === O.stroke || fn === O.closeStroke) && rings.length && lw * lwScale >= 2) {
        // concrete drawn as a thick grey line (a wall stroked to its thickness): each stretch of the line
        // becomes a filled rectangle as wide as the line, so it reads like grey poché
        var W2 = lw * lwScale / 2;
        rings.forEach(function (r) {
          if (r.curved) return;
          var pts = r.slice(); if ((r.closed || fn === O.closeStroke) && pts.length > 2) pts.push(pts[0]);
          for (var k = 0; k + 1 < pts.length; k++) {
            var a = pts[k], b = pts[k + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
            var ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy * W2, ny = ux * W2, ex = ux * W2, ey = uy * W2;
            fills.push({ rgb: strokeRGB.slice(), stroked: true, eo: false, rings: [[[a[0] - ex + nx, a[1] - ey + ny], [b[0] + ex + nx, b[1] + ey + ny], [b[0] + ex - nx, b[1] + ey - ny], [a[0] - ex - nx, a[1] - ey - ny]]] });
          }
        });
        rings = [];
      }
      else if (FILLS.indexOf(fn) >= 0) {
        if (rings.length) fills.push({ rgb: fillRGB.slice(), rings: rings, eo: fn === O.eoFill || fn === O.eoFillStroke || fn === O.closeEOFillStroke });
        rings = [];
      } else if (fn === O.stroke || fn === O.closeStroke || fn === O.endPath) rings = [];
      if (fn === O.save) { stack.push(ctm.slice()); cstack.push([fillRGB.slice(), strokeRGB.slice(), lw]); }
      else if (fn === O.restore) { ctm = stack.pop() || ctm; var cs = cstack.pop(); if (cs) { fillRGB = cs[0]; strokeRGB = cs[1]; lw = cs[2]; } }
      else if (fn === O.transform) ctm = Ut.transform(ctm, args);
      else if (fn === O.paintFormXObjectBegin) { stack.push(ctm.slice()); if (args && args[0]) ctm = Ut.transform(ctm, args[0]); }
      else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
      else if (fn === O.constructPath) {
        var M = Ut.transform(vp.transform, ctm), sub = args[0], co = args[1], j = 0, cur = null, start = null, ring = null;
        lwScale = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2]));
        rings = [];
        var addPt = function (p) { if (!ring) { ring = []; rings.push(ring); } ring.push(p); };
        var ap = function (x, y) { return Ut.applyTransform([x, y], M); };
        var push = function (a, b) { if (a && b && (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 0.05)) out.push([a[0], a[1], b[0], b[1]]); };
        for (var q = 0; q < sub.length; q++) {
          var op = sub[q];
          if (op === O.moveTo) { cur = start = ap(co[j], co[j + 1]); j += 2; ring = null; addPt(cur); }
          else if (op === O.lineTo) { var p = ap(co[j], co[j + 1]); j += 2; push(cur, p); cur = p; addPt(p); }
          else if (op === O.curveTo) { cur = ap(co[j + 4], co[j + 5]); j += 6; addPt(cur); ring.curved = true; }
          else if (op === O.curveTo2 || op === O.curveTo3) { cur = ap(co[j + 2], co[j + 3]); j += 4; addPt(cur); ring.curved = true; }
          else if (op === O.rectangle) {
            var x = co[j], y = co[j + 1], w = co[j + 2], h = co[j + 3]; j += 4;
            var r0 = ap(x, y), r1 = ap(x + w, y), r2 = ap(x + w, y + h), r3 = ap(x, y + h);
            push(r0, r1); push(r1, r2); push(r2, r3); push(r3, r0); cur = start = r0;
            rings.push([r0, r1, r2, r3]); ring = null;
          } else if (op === O.closePath) { push(cur, start); cur = start; if (ring) ring.closed = true; ring = null; }
        }
      }
    }
    if (hatch.length >= 50) hatchAreas(hatch, vp).forEach(function (f) { fills.push(f); });
    // columns drawn as a dark outline full of concrete stipple (grey dots much denser than a slab's dot
    // pattern): the outline becomes a grey filled column
    if (outl.length && dots.length) {
      var cell = 4, grid = {};
      dots.forEach(function (d) { var k = Math.floor(d[0] / cell) + ',' + Math.floor(d[1] / cell); (grid[k] = grid[k] || []).push(d); });
      var slabDensity = dots.length / (vp.width * vp.height);
      outl.forEach(function (b) {
        var n = 0, area = (b[2] - b[0]) * (b[3] - b[1]);
        for (var gx = Math.floor(b[0] / cell); gx <= Math.floor(b[2] / cell); gx++) for (var gy = Math.floor(b[1] / cell); gy <= Math.floor(b[3] / cell); gy++) {
          (grid[gx + ',' + gy] || []).forEach(function (d) { if (d[0] > b[0] && d[0] < b[2] && d[1] > b[1] && d[1] < b[3]) n++; });
        }
        if (n >= 8 && n / area > Math.max(0.25, 3 * slabDensity)) fills.push({ rgb: [150, 150, 150], stipple: true, eo: false, rings: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]] });
      });
    }
    // grey fills only: not white, not black, not coloured
    // walls read only the lighter concrete grey; isolated columns may be drawn a shade darker
    var grey = function (f, lo) { var mx = Math.max(f.rgb[0], f.rgb[1], f.rgb[2]), mn = Math.min(f.rgb[0], f.rgb[1], f.rgb[2]); return mx - mn <= 16 && mx >= lo && mx <= 240; };
    P.fills = fills.filter(function (f) { return grey(f, 110); });
    P.colFills = fills.filter(function (f) { return grey(f, 70); });
    P.allFills = fills;
    // framed boxes on the sheet (key plan, legend, schedules, notes): nothing inside them is detected
    P.frames = outl.filter(function (b) { var w = b[2] - b[0], h = b[3] - b[1]; return w > 0.04 * vp.width && h > 0.04 * vp.height && w < 0.6 * vp.width && h < 0.6 * vp.height; });
    return out;
  }

  // Paint grey hatch lines onto a grid, close the small gaps between the lines, and return the painted
  // areas as filled rectangles (rows of pixels merged into blocks), so hatched concrete reads like grey poché.
  function hatchAreas(hatch, vp) {
    var R = 2, W = Math.ceil(vp.width * R), H = Math.ceil(vp.height * R);
    if (W * H > 40e6) { R = Math.sqrt(40e6 / (vp.width * vp.height)); W = Math.ceil(vp.width * R); H = Math.ceil(vp.height * R); }
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d'); g.lineCap = 'butt'; g.lineJoin = 'miter'; g.strokeStyle = '#000';
    var rgb = hatch[0].rgb;
    hatch.forEach(function (h) {
      g.lineWidth = Math.max(1, h.w * R);
      g.beginPath(); g.moveTo(h.pts[0][0] * R, h.pts[0][1] * R);
      for (var k = 1; k < h.pts.length; k++) g.lineTo(h.pts[k][0] * R, h.pts[k][1] * R);
      g.stroke();
    });
    var data = g.getImageData(0, 0, W, H).data, on = new Uint8Array(W * H), i, x, y;
    for (i = 0; i < W * H; i++) on[i] = data[i * 4 + 3] > 60 ? 1 : 0;
    // closing (dilate then erode) by r pixels: joins the hatch lines into one solid area without growing it
    var r = Math.max(1, Math.round(R * 1.2));
    var pass = function (src, grow) {
      var a = new Uint8Array(W * H), b = new Uint8Array(W * H), v, run;
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        v = grow ? 0 : 1;
        for (var d = -r; d <= r; d++) { var xx = x + d; var q = xx < 0 || xx >= W ? (grow ? 0 : 1) : src[y * W + xx]; if (grow ? q : !q) { v = grow ? 1 : 0; break; } }
        a[y * W + x] = v;
      }
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        v = grow ? 0 : 1;
        for (var e = -r; e <= r; e++) { var yy = y + e; var q2 = yy < 0 || yy >= H ? (grow ? 0 : 1) : a[yy * W + x]; if (grow ? q2 : !q2) { v = grow ? 1 : 0; break; } }
        b[y * W + x] = v;
      }
      return b;
    };
    on = pass(pass(on, true), false);
    // hatch stops under the wall's outline: grow by half an outline width (about 1/2pt) to reach its edge
    r = Math.max(1, Math.round(R * 0.5)); on = pass(on, true);
    // rows of runs, stacked into rectangles while the run stays the same
    var open = {}, rects = [];
    for (y = 0; y <= H; y++) {
      var runs = {};
      if (y < H) for (x = 0; x < W; x++) if (on[y * W + x]) { var x0 = x; while (x < W && on[y * W + x]) x++; runs[x0 + ',' + x] = [x0, x]; }
      Object.keys(open).forEach(function (k) { if (!runs[k]) { rects.push(open[k]); delete open[k]; } });
      Object.keys(runs).forEach(function (k) { if (open[k]) open[k][3] = y + 1; else open[k] = [runs[k][0], y, runs[k][1], y + 1]; });
    }
    return rects.filter(function (q) { return (q[2] - q[0]) >= 2 && (q[3] - q[1]) >= 1; }).map(function (q) {
      var a0 = q[0] / R, b0 = q[1] / R, a1 = q[2] / R, b1 = q[3] / R;
      return { rgb: rgb, hatch: true, eo: false, rings: [[[a0, b0], [a1, b0], [a1, b1], [a0, b1]]] };
    });
  }
  function detectScaleText(str) {
    var m = str.replace(/[’′]/g, "'").replace(/[”″]/g, '"').match(/(\d+\s*\d*\/\d+|\d+)\s*"?\s*=\s*1\s*'\s*-?\s*0?\s*"?/);
    if (!m) return;
    var paper = parseInchPart(m[1].replace(/\s+/, ' '));
    if (!(paper > 0)) return;
    setPdfScale(12 / paper, true);
    P.scaleNote = 'Scale ' + m[0].trim() + ' read from the drawing.';
  }
  function setPdfScale(R, fromText) {
    P.R = R;
    var sel = $('pdf-scale'), match = Array.prototype.filter.call(sel.options, function (o) { return Math.abs(+o.value - R) < 0.01; })[0];
    sel.value = match ? match.value : 'custom';
    rebuildPdfHash();
    if (!fromText) renderAll();
  }
  function rebuildPdfHash() {
    var cell = 24, h = {};
    P.segs.forEach(function (sg) {
      [[sg[0], sg[1]], [sg[2], sg[3]]].forEach(function (q) {
        var w = pdfToWorld(q[0], q[1]), key = Math.floor(w.x / cell) + ',' + Math.floor(w.y / cell);
        (h[key] = h[key] || []).push(w);
      });
    });
    P.hash = { cell: cell, map: h };
  }
  function pdfSnap(raw, rad) {
    if (!P.hash) return null;
    var c = P.hash.cell, cx = Math.floor(raw.x / c), cy = Math.floor(raw.y / c), r = Math.ceil(rad / c), best = null, bd = rad;
    for (var i = cx - r; i <= cx + r; i++) for (var j = cy - r; j <= cy + r; j++) {
      (P.hash.map[i + ',' + j] || []).forEach(function (p) { var d = dist(p, raw); if (d < bd) { bd = d; best = p; } });
    }
    return best ? { x: Math.round(best.x * 16) / 16, y: Math.round(best.y * 16) / 16, snap: true } : null;
  }
  function renderPdf() {
    gPdf.innerHTML = '';
    if (!P.doc || !P.img || !P.show || U.tab === 'concrete' || U.tab === 'formplan') return;
    var k = pdfK(), tl = W2S({ x: 0, y: P.vh * k });
    el('image', { href: P.img, x: tl.x, y: tl.y, width: P.vw * k * U.view.s, height: P.vh * k * U.view.s, preserveAspectRatio: 'none',
      style: 'filter:invert(1) hue-rotate(180deg);opacity:' + P.op, 'pointer-events': 'none' }, gPdf);
  }
  function fitPdf() {
    var r = svg.getBoundingClientRect(), k = pdfK();
    var w = P.vw * k, h = P.vh * k;
    U.view.s = Math.min((r.width - 40) / w, (r.height - 40) / h);
    U.view.ox = r.width / 2 - w / 2 * U.view.s; U.view.oy = r.height / 2 + h / 2 * U.view.s;
    renderAll();
  }
  function setCalib(on) {
    P.calib = on; P.calibPts = [];
    $('pdf-calib').classList.toggle('on', on);
    $('pdf-calib').textContent = on ? '✕ Cancel calibration' : '📏 Calibrate: click 2 points';
    $('pdf-calib-row').classList.add('hidden'); $('pdf-calib-apply-row').classList.add('hidden');
    svg.classList.toggle('select', U.tab === 'structure' && U.tool === 'pdf' && !on);
    renderOverlay();
  }
  function calibClick(p) {
    if (P.calibPts.length >= 2) P.calibPts = [];
    P.calibPts.push({ x: p.x, y: p.y });
    if (P.calibPts.length === 2) {
      $('pdf-calib-meas').value = fmt(dist(P.calibPts[0], P.calibPts[1]));
      $('pdf-calib-row').classList.remove('hidden'); $('pdf-calib-apply-row').classList.remove('hidden');
      setTimeout(function () { $('pdf-calib-real').focus(); }, 0);
    }
    renderOverlay();
  }
  function applyCalib() {
    var real = parseLen($('pdf-calib-real').value, 'ft');
    var meas = P.calibPts.length === 2 ? dist(P.calibPts[0], P.calibPts[1]) : 0;
    if (!(real > 0) || !(meas > 0)) { pdfStatus('Enter the real distance', true); return; }
    setPdfScale(P.R * real / meas);
    pdfStatus('Scale calibrated: 1" on paper = ' + fmt(P.R) + '.');
    setCalib(false); fitPdf();
  }
  // The sheet's title block: a strip along the right (or bottom) edge, fenced off from the drawing by a
  // line that runs nearly the full height (width) of the sheet, with the sheet border beyond it.
  // Returns a test for "this pdf point is in the drawing area" (true everywhere when there is none).
  function drawingArea() {
    var W = P.vw, H = P.vh, vx = [], hy = [], byX = {}, byY = {};
    // solid lines only: pieces on one line are joined when they touch (gaps under 1pt), so dashed grid
    // lines never count
    P.segs.forEach(function (s) {
      if (Math.abs(s[0] - s[2]) < 0.5) { var kx = Math.round((s[0] + s[2]) / 2); (byX[kx] = byX[kx] || []).push([Math.min(s[1], s[3]), Math.max(s[1], s[3])]); }
      if (Math.abs(s[1] - s[3]) < 0.5) { var ky = Math.round((s[1] + s[3]) / 2); (byY[ky] = byY[ky] || []).push([Math.min(s[0], s[2]), Math.max(s[0], s[2])]); }
    });
    var longest = function (iv) {
      iv.sort(function (a, b) { return a[0] - b[0]; });
      var best = 0, c0 = iv[0][0], c1 = iv[0][1];
      iv.forEach(function (q) { if (q[0] <= c1 + 1) c1 = Math.max(c1, q[1]); else { best = Math.max(best, c1 - c0); c0 = q[0]; c1 = q[1]; } });
      return Math.max(best, c1 - c0);
    };
    Object.keys(byX).forEach(function (k) { if (longest(byX[k]) >= 0.85 * H) vx.push(+k); });
    Object.keys(byY).forEach(function (k) { if (longest(byY[k]) >= 0.85 * W) hy.push(+k); });
    var edge = function (vals, size) {
      vals.sort(function (a, b) { return a - b; });
      var last = vals[vals.length - 1];
      var c = vals.filter(function (v) { return v > 0.6 * size && last - v > 0.02 * size; });
      return c.length ? c[0] : null;
    };
    var xe = edge(vx, W), ye = edge(hy, H), fr = P.frames || [];
    return function (x, y) {
      return (xe == null || x < xe) && (ye == null || y < ye) && !fr.some(function (b) { return x > b[0] && x < b[2] && y > b[1] && y < b[3]; });
    };
  }
  function detectFromPdf() {
    if (!P.segs.length) { pdfStatus('This page has no vector lines to detect walls from.', true); return; }
    // nothing in the title block is detected (logos, stamps, tables drawn with grey fills)
    var inDwg = drawingArea();
    var fillIn = function (f) { return f.rings.every(function (r) { return r.every(function (q) { return inDwg(q[0], q[1]); }); }); };
    var P0 = { fills: P.fills, colFills: P.colFills, segs: P.segs };
    P.fills = (P.fills || []).filter(fillIn); P.colFills = (P.colFills || []).filter(fillIn);
    P.segs = P.segs.filter(function (s) { return inDwg(s[0], s[1]) && inDwg(s[2], s[3]); });
    try { detectFromPdf0(); } finally { P.fills = P0.fills; P.colFills = P0.colFills; P.segs = P0.segs; }
  }
  // the same wall found twice (outline and hatch of one wall, a little different in thickness) is one wall:
  // two straight pieces on the same line that overlap along most of the shorter one become one piece
  // covering both. Left as two, they formed on top of each other once a core box came off.
  function mergeDuplicates(list) {
    var axis = function (w) {
      var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) return null;
      if (Math.abs(w.y2 - w.y1) < 0.02 * L) return { hz: true, c: (w.y1 + w.y2) / 2, a: Math.min(w.x1, w.x2), b: Math.max(w.x1, w.x2) };
      if (Math.abs(w.x2 - w.x1) < 0.02 * L) return { hz: false, c: (w.x1 + w.x2) / 2, a: Math.min(w.y1, w.y2), b: Math.max(w.y1, w.y2) };
      return null;
    };
    var out = list.slice(), again = true;
    while (again) {
      again = false;
      for (var i = 0; i < out.length && !again; i++) for (var j = i + 1; j < out.length && !again; j++) {
        var p = out[i], q = out[j], A = axis(p), B = axis(q);
        if (!A || !B || A.hz !== B.hz) continue;
        if (Math.abs(A.c - B.c) > Math.max(p.t, q.t) / 2) continue;
        // a short piece lying inside a longer wall (a column or thickening read on the wall line, about as
        // thick as the wall) is part of that wall: drop it, or it formed as a stub with corners mid-wall
        var inP = B.a >= A.a - 1 && B.b <= A.b + 1, inQ = A.a >= B.a - 1 && A.b <= B.b + 1;
        if (inP && q.t <= p.t + 2 && (B.b - B.a) < (A.b - A.a)) { out.splice(j, 1); again = true; continue; }
        if (inQ && p.t <= q.t + 2 && (A.b - A.a) < (B.b - B.a)) { out.splice(i, 1); again = true; continue; }
        if (p.partOfWall !== q.partOfWall) continue;
        var ov = Math.min(A.b, B.b) - Math.max(A.a, B.a);
        if (ov < 0.5 * Math.min(A.b - A.a, B.b - B.a)) continue;
        var lo = Math.min(A.c - p.t / 2, B.c - q.t / 2), hi = Math.max(A.c + p.t / 2, B.c + q.t / 2), c = (lo + hi) / 2;
        var a = Math.min(A.a, B.a), b = Math.max(A.b, B.b);
        var m = A.hz ? { x1: a, y1: c, x2: b, y2: c, t: hi - lo } : { x1: c, y1: a, x2: c, y2: b, t: hi - lo };
        if (p.partOfWall) m.partOfWall = true;
        out.splice(j, 1); out[i] = m; again = true;
      }
    }
    return out;
  }
  // an L corner drawn with one wall running a few inches past the other one's centre line (the poché of
  // the two walls overlapping at the corner) meets at one point: the end of each wall moves onto the other
  // wall's centre line. Left apart, the corner was formed as a T with a stub, a bulkhead and loose pieces.
  function snapCorners(list) {
    var ax = function (w) {
      var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) return null;
      if (Math.abs(w.y2 - w.y1) < 0.02 * L) return 'h';
      if (Math.abs(w.x2 - w.x1) < 0.02 * L) return 'v';
      return null;
    };
    list.forEach(function (a) {
      if (ax(a) !== 'h') return;
      list.forEach(function (b) {
        if (ax(b) !== 'v') return;
        var ay = (a.y1 + a.y2) / 2, bx = (b.x1 + b.x2) / 2;
        [1, 2].forEach(function (i) {
          var ex = a['x' + i];
          if (Math.abs(ex - bx) > b.t / 2 + 2) return;
          [1, 2].forEach(function (j) {
            var fy = b['y' + j];
            if (Math.abs(fy - ay) > a.t / 2 + 2) return;
            // only a real corner: each wall runs away from the other one
            var aOther = a['x' + (3 - i)], bOther = b['y' + (3 - j)];
            if (Math.abs(aOther - bx) < a.t || Math.abs(bOther - ay) < b.t) return;
            a['x' + i] = bx; a.y1 = a.y2 = ay;
            b['y' + j] = ay; b.x1 = b.x2 = bx;
          });
        });
      });
    });
    return list;
  }
  // one column drawn across a gridline comes out of the PDF as two rectangles (the gridline cuts the
  // hatch or stipple): rectangles that overlap or touch, side by side on one line, are one column
  function mergeSplitColumns(list) {
    var box = function (c) { return { x0: c.x - c.a / 2, x1: c.x + c.a / 2, y0: c.y - c.b / 2, y1: c.y + c.b / 2 }; };
    var out = list.slice(), again = true;
    while (again) {
      again = false;
      for (var i = 0; i < out.length && !again; i++) for (var j = i + 1; j < out.length && !again; j++) {
        var A = box(out[i]), B = box(out[j]), g = 2;
        if (A.x0 > B.x1 + g || B.x0 > A.x1 + g || A.y0 > B.y1 + g || B.y0 > A.y1 + g) continue;
        // on one line: the two share most of their width (stacked) or of their depth (side by side)
        var ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
        var mw = Math.min(A.x1 - A.x0, B.x1 - B.x0), mh = Math.min(A.y1 - A.y0, B.y1 - B.y0);
        if (!(ox >= 0.7 * mw || oy >= 0.7 * mh)) continue;
        var x0 = Math.min(A.x0, B.x0), x1 = Math.max(A.x1, B.x1), y0 = Math.min(A.y0, B.y0), y1 = Math.max(A.y1, B.y1);
        // across the line the column keeps the size of the bigger piece (the smaller one can carry the
        // gridline's or tag's extra width)
        var big = (A.x1 - A.x0) * (A.y1 - A.y0) >= (B.x1 - B.x0) * (B.y1 - B.y0) ? A : B;
        var stacked = ox >= 0.7 * mw && !(oy >= 0.7 * mh) || (ox >= 0.7 * mw && oy >= 0.7 * mh && big.y1 - big.y0 >= big.x1 - big.x0);
        if (stacked) { x0 = big.x0; x1 = big.x1; } else { y0 = big.y0; y1 = big.y1; }
        var m = {}; for (var k in out[i]) m[k] = out[i][k];
        m.x = (x0 + x1) / 2; m.y = (y0 + y1) / 2; m.a = x1 - x0; m.b = y1 - y0;
        out.splice(j, 1); out[i] = m; again = true;
      }
    }
    return out;
  }
  function detectFromPdf0() {
    var tMin = parseLen($('pdf-tmin').value, 'in'), tMax = parseLen($('pdf-tmax').value, 'in'), h = parseLen($('pdf-h').value, 'ft');
    if (!(tMin > 0 && tMax > tMin && h > 0)) { pdfStatus('Check thickness range and height', true); return; }
    var useFill = $('pdf-fill').checked && P.fills && P.fills.length, found, cols = [];
    if (useFill) {
      // walls = the grey-filled areas only (A wall is formed where the drawing shows concrete poché)
      var toWorld = function (f) { return { eo: f.eo, rings: f.rings.map(function (r) { var w = r.map(function (q) { return pdfToWorld(q[0], q[1]); }); w.curved = !!r.curved; return w; }) }; };
      var polys = P.fills.map(toWorld);
      cols = window.FramiDetect.detectFilledColumns((P.colFills || P.fills).map(toWorld), { cMax: Math.max(60, tMax) });
      found = window.FramiDetect.detectFilledWalls(polys, { tMin: tMin, tMax: tMax });
      // a short "wall" that is really one of the columns: keep it as a column
      var inCol = function (c, x, y) { return Math.abs(x - c.x) <= c.a / 2 + 1 && Math.abs(y - c.y) <= c.b / 2 + 1; };
      // ...unless the piece touches another wall: then it is part of that wall (a thickened wall end,
      // a return at a core corner), not a separate column
      var touches = function (c, w) {
        var mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2;
        if (inCol(c, mx, my)) return false;
        var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) return false;
        var ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, g = 2;
        if (Math.abs(ux) < 0.02 || Math.abs(uy) < 0.02) {
          // straight along an axis: the column (2" bigger all round) overlaps the wall's rectangle
          var hz = Math.abs(uy) < 0.02, h2 = w.t / 2;
          var wx0 = hz ? Math.min(w.x1, w.x2) : w.x1 - h2, wx1 = hz ? Math.max(w.x1, w.x2) : w.x1 + h2;
          var wy0 = hz ? w.y1 - h2 : Math.min(w.y1, w.y2), wy1 = hz ? w.y1 + h2 : Math.max(w.y1, w.y2);
          return c.x - c.a / 2 - g < wx1 && c.x + c.a / 2 + g > wx0 && c.y - c.b / 2 - g < wy1 && c.y + c.b / 2 + g > wy0;
        }
        return [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]].some(function (k) {
          var x = c.x + k[0] * (c.a / 2 + g), y = c.y + k[1] * (c.b / 2 + g);
          var s = (x - w.x1) * ux + (y - w.y1) * uy, d = Math.abs((x - w.x1) * -uy + (y - w.y1) * ux);
          return s > -g && s < L + g && d < w.t / 2 + g;
        });
      };
      var asWall = [];
      // the rectangle at the end of a wall is its return: the wall runs on to the middle of the rectangle and
      // the return runs from the wall's centre line to the far side of the rectangle, so the two meet as an
      // L corner and the concrete at the corner is covered
      var returnPiece = function (c, w) {
        var hzW = Math.abs(w.y2 - w.y1) < 0.02 * Math.hypot(w.x2 - w.x1, w.y2 - w.y1), vtW = Math.abs(w.x2 - w.x1) < 0.02 * Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        var cx0 = c.x - c.a / 2, cx1 = c.x + c.a / 2, cy0 = c.y - c.b / 2, cy1 = c.y + c.b / 2;
        if (hzW && (c.x > Math.max(w.x1, w.x2) - c.a / 2 - 2 || c.x < Math.min(w.x1, w.x2) + c.a / 2 + 2)) {
          var endR = Math.abs(c.x - Math.max(w.x1, w.x2)) < Math.abs(c.x - Math.min(w.x1, w.x2));
          if (endR) { if (w.x1 > w.x2) w.x1 = c.x; else w.x2 = c.x; } else { if (w.x1 < w.x2) w.x1 = c.x; else w.x2 = c.x; }
          var far = Math.abs(cy0 - w.y1) > Math.abs(cy1 - w.y1) ? cy0 : cy1;
          if (Math.abs(far - w.y1) > w.t / 2 + 1) return { x1: c.x, y1: w.y1, x2: c.x, y2: far, t: c.a, partOfWall: true };
        } else if (vtW && (c.y > Math.max(w.y1, w.y2) - c.b / 2 - 2 || c.y < Math.min(w.y1, w.y2) + c.b / 2 + 2)) {
          var endT = Math.abs(c.y - Math.max(w.y1, w.y2)) < Math.abs(c.y - Math.min(w.y1, w.y2));
          if (endT) { if (w.y1 > w.y2) w.y1 = c.y; else w.y2 = c.y; } else { if (w.y1 < w.y2) w.y1 = c.y; else w.y2 = c.y; }
          var farX = Math.abs(cx0 - w.x1) > Math.abs(cx1 - w.x1) ? cx0 : cx1;
          if (Math.abs(farX - w.x1) > w.t / 2 + 1) return { x1: w.x1, y1: c.y, x2: farX, y2: c.y, t: c.b, partOfWall: true };
        }
        var hz = c.a >= c.b, L2 = Math.max(c.a, c.b) / 2;
        return hz ? { x1: c.x - L2, y1: c.y, x2: c.x + L2, y2: c.y, t: c.b, partOfWall: true } : { x1: c.x, y1: c.y - L2, x2: c.x, y2: c.y + L2, t: c.a, partOfWall: true };
      };
      cols = cols.filter(function (c) {
        var own = found.filter(function (f) { return inCol(c, (f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2); });
        var host = found.filter(function (w) { return own.indexOf(w) < 0 && touches(c, w); })[0];
        if (!host) return true;
        // part of a wall: a wall piece made from the rectangle replaces any piece found there
        own.forEach(function (f) { f.drop = true; });
        asWall.push(returnPiece(c, host));
        return false;
      });
      found = found.filter(function (f) { return !f.drop; }).concat(asWall.filter(Boolean));
      found = found.filter(function (f) { var mx = (f.x1 + f.x2) / 2, my = (f.y1 + f.y2) / 2; return !cols.some(function (c) { return inCol(c, mx, my); }); });
      // drop columns already in the plan or lying inside a wall
      var inWall = function (c, w) {
        var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1) return false;
        var ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, s = (c.x - w.x1) * ux + (c.y - w.y1) * uy, d = Math.abs((c.x - w.x1) * -uy + (c.y - w.y1) * ux);
        return s > -1 && s < L + 1 && d < w.t / 2 + 1;
      };
      cols = cols.filter(function (c) {
        return !(S.columns || []).some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) < 3; }) && !found.concat(S.walls).some(function (w) { return inWall(c, w); });
      });
    } else {
      var segs = P.segs.map(function (sg) { var a = pdfToWorld(sg[0], sg[1]), b = pdfToWorld(sg[2], sg[3]); return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }; });
      found = window.FramiDetect.detectWalls(segs, { tMin: tMin, tMax: tMax });
    }
    found = snapCorners(mergeDuplicates(found));
    var fresh = found.filter(function (f) {
      return !S.walls.some(function (w) {
        return (Math.hypot(w.x1 - f.x1, w.y1 - f.y1) < 1 && Math.hypot(w.x2 - f.x2, w.y2 - f.y2) < 1) || (Math.hypot(w.x1 - f.x2, w.y1 - f.y2) < 1 && Math.hypot(w.x2 - f.x1, w.y2 - f.y1) < 1);
      });
    });
    // a short wall piece standing on its own (no wall touching it) is a column, not a shearwall
    if (fresh.length) {
      var tmp = fresh.map(function (f, i) { return { id: '_f' + i, x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2, t: f.t, h: h }; });
      var single = {};
      E.groupWalls(S.walls.concat(tmp)).forEach(function (g) { if (g.ids.length === 1) single[g.ids[0]] = 1; });
      fresh = fresh.filter(function (f, i) {
        if (f.partOfWall || !single['_f' + i] || !columnLike(tmp[i])) return true;
        var c = wallAsColumn(tmp[i]);
        if (!(S.columns || []).some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) < 3; })) cols.push(c);
        return false;
      });
    }
    if (!fresh.length && !cols.length) { pdfStatus(found.length ? 'No new walls: all detected walls are already in the plan.' : 'No walls found' + (useFill ? ' in the grey-filled areas' : '') + '. Check the scale and the thickness range.', !found.length); return; }
    pushUndo();
    // detected sizes go to whole inches (1/2" and under rounds down, over 1/2" rounds up)
    var RI = C.roundIn;
    cols = mergeSplitColumns(cols);
    fresh.forEach(function (f) { newWall({ x: RI(f.x1), y: RI(f.y1) }, { x: RI(f.x2), y: RI(f.y2) }, RI(f.t), h); });
    cols.forEach(function (c) { c.x = RI(c.x); c.y = RI(c.y); c.a = RI(c.a); c.b = RI(c.b); });
    if (cols.length && !S.columns) S.columns = [];
    cols.forEach(function (c) { S.columns.push({ id: 'C' + (S.nextId++), x: c.x, y: c.y, a: c.a, b: c.b, h: h, chamfer: false }); });
    var boxes = $('pdf-cores').checked ? closeCores(coreSeeds(), true) : 0;
    changed();
    var parts = [];
    if (fresh.length) parts.push(fresh.length + ' wall' + (fresh.length > 1 ? 's' : ''));
    if (cols.length) parts.push(cols.length + ' column' + (cols.length > 1 ? 's' : ''));
    if (boxes) parts.push(boxes + ' core' + (boxes > 1 ? 's' : '') + ' closed as box' + (boxes > 1 ? 'es' : ''));
    pdfStatus(parts.join(', ') + ' added' + (useFill ? ' from the grey-filled concrete' : ' from line pairs') + '. Review them: Select one to edit or delete it, Undo removes them all.');
  }
  function removePdf() {
    if (P.img) URL.revokeObjectURL(P.img);
    P.doc = null; P.img = null; P.segs = []; P.fills = []; P.colFills = []; P.allFills = []; P.hash = null; P.scaleNote = ''; setCalib(false);
    $('pdf-ctrls').classList.add('hidden'); $('pdf-name').textContent = 'No drawing loaded. Works best with PDFs exported from CAD (vector line work).';
    pdfStatus(''); renderAll();
  }
  // collapse / expand buttons on the floating tool boxes, remembered per box
  function bindCollapse() {
    var store = {};
    try { store = JSON.parse(localStorage.getItem('frami-collapsed') || '{}'); } catch (e) { store = {}; }
    Array.prototype.forEach.call(document.querySelectorAll('.fpanel'), function (fp) {
      var hdr = fp.querySelector('.fp-hdr'); if (!hdr || hdr.querySelector('.fp-tog')) return;
      var btn = document.createElement('button');
      btn.className = 'fp-tog'; btn.type = 'button';
      var set = function (c) {
        fp.classList.toggle('collapsed', c);
        btn.textContent = c ? '▾' : '▴';
        btn.title = c ? 'Expand this box' : 'Collapse this box';
      };
      hdr.appendChild(btn);
      set(!!store[fp.id]);
      hdr.addEventListener('click', function (e) {
        e.stopPropagation();
        var c = !fp.classList.contains('collapsed'); set(c);
        store[fp.id] = c;
        try { localStorage.setItem('frami-collapsed', JSON.stringify(store)); } catch (err) { /* storage blocked */ }
      });
    });
  }
  function bindPdf() {
    $('pdf-load').onclick = function () { $('pdf-file').click(); };
    $('pdf-file').onchange = function () { var f = this.files[0]; if (f) loadPdfFile(f); this.value = ''; };
    $('pdf-page').onchange = function () { loadPdfPage(+this.value); };
    $('pdf-scale').onchange = function () { if (this.value !== 'custom') { setPdfScale(+this.value); fitPdf(); } };
    $('pdf-calib').onclick = function () { setCalib(!P.calib); };
    $('pdf-calib-apply').onclick = applyCalib;
    $('pdf-calib-real').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); applyCalib(); } };
    $('pdf-show').onchange = function () { P.show = this.checked; renderAll(); };
    $('pdf-op').oninput = function () { P.op = +this.value; renderPdf(); };
    $('pdf-detect').onclick = detectFromPdf;
    $('pdf-remove').onclick = removePdf;
  }

  // ---------- UI wiring ----------
  var toastT = null;
  function flash(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function setTab(t) {
    U.tab = t;
    document.querySelectorAll('#tabs [data-tab]').forEach(function (b) { b.classList.toggle('act', b.dataset.tab === t); });
    $('tools-structure').classList.toggle('hidden', t !== 'structure');
    $('tools-formwork').classList.toggle('hidden', t !== 'formwork' && t !== 'formplan');
    $('view-plan').classList.toggle('hidden', t === 'material' || t === 'sheets');
    $('view-material').classList.toggle('hidden', t !== 'material');
    $('view-sheets').classList.toggle('hidden', t !== 'sheets');
    if (t === 'sheets') renderSheets();
    $('card-legend').classList.toggle('hidden', t === 'structure' || t === 'concrete');
    endChain(); U.rectFirst = null;
    updatePanels();
    setTimeout(renderAll, 0);
  }
  function setTool(t) {
    U.tool = t; endChain(); U.rectFirst = null;
    document.querySelectorAll('[data-tool]').forEach(function (b) { b.classList.toggle('act', b.dataset.tool === t); });
    updatePanels(); renderOverlay();
  }
  function updatePanels() {
    var st = U.tab === 'structure';
    $('panel-wall').classList.toggle('hidden', !(st && U.tool === 'wall'));
    $('panel-rect').classList.toggle('hidden', !(st && U.tool === 'rect'));
    $('panel-pdf').classList.toggle('hidden', !(st && U.tool === 'pdf'));
    $('panel-column').classList.toggle('hidden', !(st && U.tool === 'column'));
    $('panel-pilaster').classList.toggle('hidden', !(st && U.tool === 'pilaster'));
    if (U.tool !== 'pdf') setCalib(false);
    svg.classList.toggle('select', !st || U.tool === 'select' || (U.tool === 'pdf' && !P.calib));
    updateWallPanel();
  }
  function updateWallPanel() {
    var drawing = !!U.chain;
    $('wall-step').textContent = drawing ? 'NEXT POINT (length + Enter)' : 'START POINT (Enter to set)';
    $('wall-start').classList.toggle('hidden', drawing);
    $('wall-len').classList.toggle('hidden', !drawing);
  }
  // a wall short enough to be a column: up to 5'-0" long and no longer than 2.5 x its thickness
  function columnLike(w) { var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); return L <= 60 + 1e-6 && L <= 2.5 * w.t + 1e-6; }
  function wallAsColumn(w) {
    var L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1), horiz = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1);
    var r = function (v) { return Math.round(v * 2) / 2; };
    return { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2, a: r(horiz ? L : w.t), b: r(horiz ? w.t : L) };
  }
  function isolatedColumnWalls() {
    return (U.groups || E.groupWalls(S.walls)).filter(function (g) { return g.ids.length === 1 && columnLike(g.walls[0]); }).map(function (g) { return g.walls[0]; });
  }
  function convertToColumns(ws) {
    if (!ws.length) return;
    pushUndo();
    if (!S.columns) S.columns = [];
    var ids = {};
    ws.forEach(function (w) {
      var c = wallAsColumn(w);
      S.columns.push({ id: 'C' + (S.nextId++), x: c.x, y: c.y, a: c.a, b: c.b, h: w.h, chamfer: false });
      ids[w.id] = 1;
    });
    S.walls = S.walls.filter(function (w) { return !ids[w.id]; });
    U.sel = null;
    changed();
    flash(ws.length + ' wall' + (ws.length > 1 ? 's' : '') + ' converted to column' + (ws.length > 1 ? 's' : ''));
  }
  // ---------- cores as closed boxes ----------
  // A core is formed as a box: the outside and the inside run all the way round, across door openings
  // and gaps (openings are blocked out by others). Walls and column stubs inside the core's outline are
  // replaced by four walls; each side keeps the thickness of the wall drawn on it.
  function pieceBox(o) {
    if (o.a != null) return { x0: o.x - o.a / 2, x1: o.x + o.a / 2, y0: o.y - o.b / 2, y1: o.y + o.b / 2, col: o };
    var L = Math.hypot(o.x2 - o.x1, o.y2 - o.y1), nx = -(o.y2 - o.y1) / L * o.t / 2, ny = (o.x2 - o.x1) / L * o.t / 2;
    var xs = [o.x1 + nx, o.x1 - nx, o.x2 + nx, o.x2 - nx], ys = [o.y1 + ny, o.y1 - ny, o.y2 + ny, o.y2 - ny];
    return { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs), y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys), wall: o, horiz: Math.abs(o.x2 - o.x1) >= Math.abs(o.y2 - o.y1) };
  }
  function straightWall(w) { var dx = Math.abs(w.x2 - w.x1), dy = Math.abs(w.y2 - w.y1); return Math.min(dx, dy) <= 0.04 * Math.max(dx, dy); }
  function coreBox(g, seedCols) {
    var straight = straightWall;
    if (!g.walls.every(straight)) return null;
    var pieces = g.walls.map(pieceBox).concat((seedCols || []).map(pieceBox)), used = {};
    g.walls.forEach(function (w) { used[w.id] = 1; });
    (seedCols || []).forEach(function (c) { used[c.id] = 1; });
    var bb = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    var grow = function (b) { bb.x0 = Math.min(bb.x0, b.x0); bb.x1 = Math.max(bb.x1, b.x1); bb.y0 = Math.min(bb.y0, b.y0); bb.y1 = Math.max(bb.y1, b.y1); };
    pieces.forEach(grow);
    // take in the other walls and column stubs that lie inside or overlap the outline (2" tolerance)
    var notCore = function (w) { return w.cat === 'shear' || w.cat === 'foundation'; };
    var others = freeWalls().filter(function (w) { return !used[w.id] && !w.coreBox && straight(w) && !notCore(w); }).map(pieceBox).concat(freeCols().filter(function (c) { return !used[c.id]; }).map(pieceBox));
    for (var again = true; again;) {
      again = false;
      others.forEach(function (b) {
        if (b.taken) return;
        // overlapping the outline, or in line with it across a gap of up to 18" (a stub past a door opening)
        var ox = Math.min(b.x1, bb.x1) - Math.max(b.x0, bb.x0), oy = Math.min(b.y1, bb.y1) - Math.max(b.y0, bb.y0);
        var bw = b.x1 - b.x0, bh = b.y1 - b.y0, along = function (vert) { return b.wall ? (vert ? !b.horiz : b.horiz) : true; };
        // across a gap: a stub or wall continuing a side, or a wall capping the open end
        var capY = b.wall && b.horiz && bw >= 0.6 * (bb.x1 - bb.x0), capX = b.wall && !b.horiz && bh >= 0.6 * (bb.y1 - bb.y0);
        var near = (ox > 1 && oy > 1) ||
          (ox > 1 && oy > -18 && ((along(true) && (b.x0 - bb.x0 < 40 || bb.x1 - b.x1 < 40)) || capY)) ||
          (oy > 1 && ox > -18 && ((along(false) && (b.y0 - bb.y0 < 40 || bb.y1 - b.y1 < 40)) || capX));
        var edge = b.x0 - bb.x0 < 40 || bb.x1 - b.x1 < 40 || b.y0 - bb.y0 < 40 || bb.y1 - b.y1 < 40;
        if (near && edge) { b.taken = true; pieces.push(b); grow(b); again = true; }
      });
    }
    // thickness per side from the pieces that run along it
    var side = function (name, wallsOnly) {
      var ts = pieces.filter(function (b) {
        var on = name === 'L' ? b.x0 - bb.x0 < 3 : name === 'R' ? bb.x1 - b.x1 < 3 : name === 'B' ? b.y0 - bb.y0 < 3 : bb.y1 - b.y1 < 3;
        if (!on) return false;
        var vert = name === 'L' || name === 'R', bw = b.x1 - b.x0, bh = b.y1 - b.y0;
        if (b.wall) {
          // a stub (no longer than 2.5 x its thickness) is not a wall that sets the side's thickness
          var stub = Math.hypot(b.wall.x2 - b.wall.x1, b.wall.y2 - b.wall.y1) < 2.5 * b.wall.t;
          return (vert ? !b.horiz : b.horiz) && !(wallsOnly && stub);
        }
        if (wallsOnly) return false;
        return vert ? bh >= bw - 0.5 : bw >= bh - 0.5;
      }).map(function (b) { return (name === 'L' || name === 'R') ? b.x1 - b.x0 : b.y1 - b.y0; });
      return ts.length ? Math.max.apply(null, ts.map(function (t) { return Math.min(t, 36); })) : 0;
    };
    // a side counts when anything runs along it; its thickness comes from its walls. A side made only of
    // stubs or columns (door jambs, pilasters) takes the typical thickness of the core's walls, so the
    // four sides meet cleanly at the corners.
    var K = ['L', 'R', 'B', 'T'];
    var any = {}, t = {};
    K.forEach(function (k) { any[k] = side(k) > 0; t[k] = side(k, true); });
    var have = K.filter(function (k) { return any[k]; }).length;
    if (have < 3) return null;
    var wt = K.map(function (k) { return t[k]; }).filter(function (v) { return v > 0; }).sort(function (x, y) { return x - y; });
    if (!wt.length) wt = K.map(function (k) { return side(k); }).filter(function (v) { return v > 0; }).sort(function (x, y) { return x - y; });
    var typ = wt[Math.floor((wt.length - 1) / 2)];
    K.forEach(function (k) { if (!(t[k] > 0)) t[k] = typ; });
    var r = function (v) { return Math.round(v * 8) / 8; };
    t = { L: r(t.L), R: r(t.R), B: r(t.B), T: r(t.T) };
    if (bb.x1 - bb.x0 < t.L + t.R + 12 || bb.y1 - bb.y0 < t.B + t.T + 12) return null;
    var h = 0;
    pieces.forEach(function (b) { h = Math.max(h, (b.wall || b.col).h || 0); });
    // the widest stretch of each side with nothing drawn on it (door openings, open sides)
    var maxGap = 0;
    K.forEach(function (k) {
      var vert = k === 'L' || k === 'R', a0 = vert ? bb.y0 : bb.x0, a1 = vert ? bb.y1 : bb.x1;
      var iv = pieces.filter(function (b) {
        return k === 'L' ? b.x0 - bb.x0 < 3 : k === 'R' ? bb.x1 - b.x1 < 3 : k === 'B' ? b.y0 - bb.y0 < 3 : bb.y1 - b.y1 < 3;
      }).map(function (b) { return vert ? [b.y0, b.y1] : [b.x0, b.x1]; }).sort(function (x, y) { return x[0] - y[0]; });
      var cur = a0;
      iv.forEach(function (v) { if (v[0] > cur) maxGap = Math.max(maxGap, v[0] - cur); cur = Math.max(cur, v[1]); });
      maxGap = Math.max(maxGap, a1 - cur);
    });
    return { maxGap: maxGap, have: have, area: (bb.x1 - bb.x0) * (bb.y1 - bb.y0), bb: bb, t: t, h: h, walls: pieces.filter(function (b) { return b.wall; }).map(function (b) { return b.wall.id; }), cols: pieces.filter(function (b) { return b.col; }).map(function (b) { return b.col.id; }) };
  }
  // two parallel walls facing each other (similar length, overlapping, up to 30' apart) can be the long sides of a core
  function coreSeeds() {
    var gs = E.groupWalls(freeWalls()), seeds = gs.filter(function (g) { return g.kind === 'core'; });
    var fnd = {}; gs.forEach(function (g) { if (g.kind === 'foundation') g.ids.forEach(function (id) { fnd[id] = 1; }); });
    var ws = freeWalls().filter(function (w) { return straightWall(w) && !w.coreBox && !fnd[w.id] && w.cat !== 'shear' && w.cat !== 'foundation'; }).map(function (w) {
      var hz = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1);
      return { w: w, hz: hz, s0: hz ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2), s1: hz ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2), o: hz ? w.y1 : w.x1 };
    });
    ws.forEach(function (a, i) {
      ws.forEach(function (b, j) {
        if (j <= i || a.hz !== b.hz) return;
        var la = a.s1 - a.s0, lb = b.s1 - b.s0, ov = Math.min(a.s1, b.s1) - Math.max(a.s0, b.s0), gap = Math.abs(a.o - b.o);
        if (la < 48 || lb < 48 || ov < 0.6 * Math.min(la, lb) || Math.min(la, lb) < 0.6 * Math.max(la, lb) || gap < 36 || gap > 360) return;
        seeds.push({ seed: true, pair: true, ids: [a.w.id, b.w.id], walls: [a.w, b.w] });
      });
    });
    return seeds;
  }
  function closeCoreInRect(p, q) {
    var x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
    var inR = function (b) { var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1; };
    var walls = freeWalls().filter(function (w) { return straightWall(w) && inR(pieceBox(w)); });
    var cols = freeCols().filter(function (c) { return inR(pieceBox(c)); });
    if (!walls.length) { flash('No walls inside that rectangle'); return; }
    closeCores([{ seed: true, ids: walls.map(function (w) { return w.id; }), walls: walls, cols: cols }]);
  }
  // A core whose walls run on past a closed shaft (an elevator box with a wall or a C running off it): the box
  // is the shaft, the rectangle of wall centre lines that leaves the least open length, not the outline of
  // everything. Returns null when the whole outline is the box.
  function shaftBox(cb) {
    var ws = cb.walls.map(wallById).filter(function (w) { return w && straightWall(w); });
    if (ws.length < 3) return null;
    var seg = ws.map(function (w) {
      var hz = Math.abs(w.x2 - w.x1) >= Math.abs(w.y2 - w.y1);
      return { w: w, hz: hz, o: hz ? (w.y1 + w.y2) / 2 : (w.x1 + w.x2) / 2, s0: hz ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2), s1: hz ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2), t: w.t };
    });
    var uniq = function (a) { a.sort(function (p, q) { return p - q; }); return a.filter(function (v, i) { return !i || v - a[i - 1] > 1; }); };
    var xs = uniq(seg.filter(function (q) { return !q.hz; }).map(function (q) { return q.o; }));
    var ys = uniq(seg.filter(function (q) { return q.hz; }).map(function (q) { return q.o; }));
    if (xs.length < 2 || ys.length < 2) return null;
    // open (uncovered) length of one side: line at o, from a to b
    var open = function (hz, o, a, b) {
      var iv = seg.filter(function (q) { return q.hz === hz && Math.abs(q.o - o) < q.t / 2 + 1 && q.s1 > a && q.s0 < b; })
        .map(function (q) { return [Math.max(a, q.s0), Math.min(b, q.s1)]; }).sort(function (p, q) { return p[0] - q[0]; });
      var cov = 0, c0 = null, c1 = null;
      iv.forEach(function (v) { if (c1 == null || v[0] > c1) { if (c1 != null) cov += c1 - c0; c0 = v[0]; c1 = v[1]; } else c1 = Math.max(c1, v[1]); });
      if (c1 != null) cov += c1 - c0;
      return b - a - cov;
    };
    var rate = function (x0, x1, y0, y1) {
      var g = [open(true, y0, x0, x1), open(true, y1, x0, x1), open(false, x0, y0, y1), open(false, x1, y0, y1)];
      var sides = [x1 - x0, x1 - x0, y1 - y0, y1 - y0];
      // every side must have wall along at least a quarter of it
      if (g.some(function (v, i) { return v > 0.75 * sides[i]; })) return null;
      return g.reduce(function (p, q) { return p + q; }, 0);
    };
    var full = rate(xs[0], xs[xs.length - 1], ys[0], ys[ys.length - 1]);
    var best = null;
    for (var i = 0; i < xs.length; i++) for (var j = i + 1; j < xs.length; j++) for (var k = 0; k < ys.length; k++) for (var l = k + 1; l < ys.length; l++) {
      var x0 = xs[i], x1 = xs[j], y0 = ys[k], y1 = ys[l];
      if (x1 - x0 < 48 || y1 - y0 < 48) continue;
      if (i === 0 && j === xs.length - 1 && k === 0 && l === ys.length - 1) continue;
      var g = rate(x0, x1, y0, y1);
      if (g == null) continue;
      if (!best || g < best.g - 1 || (Math.abs(g - best.g) <= 1 && (x1 - x0) * (y1 - y0) > best.area)) best = { g: g, x0: x0, x1: x1, y0: y0, y1: y1, area: (x1 - x0) * (y1 - y0) };
    }
    if (!best || (full != null && best.g > 0.5 * full)) return null;
    // walls (and their thickness) on each side of the shaft; the parts past it stay as walls
    var on = function (q) { return q.hz ? (Math.abs(q.o - best.y0) < q.t / 2 + 1 || Math.abs(q.o - best.y1) < q.t / 2 + 1) && q.s1 > best.x0 + 1 && q.s0 < best.x1 - 1
      : (Math.abs(q.o - best.x0) < q.t / 2 + 1 || Math.abs(q.o - best.x1) < q.t / 2 + 1) && q.s1 > best.y0 + 1 && q.s0 < best.y1 - 1; };
    var tOf = function (hz, o) { var ts = seg.filter(function (q) { return q.hz === hz && Math.abs(q.o - o) < q.t / 2 + 1; }).map(function (q) { return q.t; }).sort(); return ts.length ? ts[Math.floor(ts.length / 2)] : cb.t.L; };
    var t = { L: tOf(false, best.x0), R: tOf(false, best.x1), B: tOf(true, best.y0), T: tOf(true, best.y1) };
    var absW = [], rest = [];
    seg.forEach(function (q) {
      if (!on(q)) return;
      absW.push(q.w.id);
      var lo = q.hz ? best.x0 : best.y0, hi = q.hz ? best.x1 : best.y1, w = q.w;
      var piece = function (a, c) {
        if (c - a < 6) return;
        rest.push(q.hz ? { x1: a, y1: q.o, x2: c, y2: q.o, t: w.t, h: w.h, cat: w.cat } : { x1: q.o, y1: a, x2: q.o, y2: c, t: w.t, h: w.h, cat: w.cat });
      };
      piece(q.s0, lo); piece(hi, q.s1);
    });
    var bb = { x0: best.x0 - t.L / 2, x1: best.x1 + t.R / 2, y0: best.y0 - t.B / 2, y1: best.y1 + t.T / 2 };
    var cols = cb.cols.filter(function (id) { var c = (S.columns || []).filter(function (x) { return x.id === id; })[0]; return c && c.x > bb.x0 - 2 && c.x < bb.x1 + 2 && c.y > bb.y0 - 2 && c.y < bb.y1 + 2; });
    return { bb: bb, t: t, absW: absW, rest: rest, cols: cols };
  }
  function closeCores(seeds, quiet, mustInclude) {
    var done = 0;
    if (!quiet) pushUndo();
    var live = function (w) { return freeWalls().indexOf(w) >= 0 && !w.coreBox; };
    seeds = seeds.map(function (g0) {
      return { walls: g0.walls ? g0.walls.slice() : [], cols: g0.cols || [], pair: !!g0.pair };
    });
    // best box first: walls on all 4 sides beats 3 sides, then the tighter box (so neighbouring cores never merge)
    for (var guard = 0; guard < 200; guard++) {
      var best = null;
      seeds.forEach(function (sd) {
        if (!sd.walls.length || !sd.walls.every(live)) return;
        var cb = coreBox({ walls: sd.walls }, sd.cols.filter(function (c) { return freeCols().indexOf(c) >= 0; }));
        if (cb && mustInclude && !cb.walls.some(function (id) { return mustInclude.indexOf(id) >= 0; })) return;
        if (cb && (!best || cb.have > best.have || (cb.have === best.have && cb.area < best.area))) best = cb;
      });
      if (!best) break;
      var cb = best, RI = C.roundIn, sub = shaftBox(cb);
      if (sub) { cb.bb = sub.bb; cb.t = sub.t; cb.walls = sub.absW; cb.cols = sub.cols; }
      var t = cb.t;
      var b = { x0: RI(cb.bb.x0), y0: RI(cb.bb.y0), x1: RI(cb.bb.x1), y1: RI(cb.bb.y1) };
      t = { L: RI(t.L), R: RI(t.R), B: RI(t.B), T: RI(t.T) };
      // the drawn walls stay as they are (Structure tab); the box replaces them for forming
      var core = { id: 'K' + (S.nextId++), absW: cb.walls.slice(), absC: cb.cols.slice(), walls: [] };

      var xl = b.x0 + t.L / 2, xr = b.x1 - t.R / 2, yb = b.y0 + t.B / 2, yt = b.y1 - t.T / 2;
      var sides = [[xl, yb, xr, yb, t.B], [xr, yb, xr, yt, t.R], [xr, yt, xl, yt, t.T], [xl, yt, xl, yb, t.L]];
      // a wall that runs on past the shaft in line with one of its sides: that box side runs on with it
      // (the shaft's other wall then meets it as a T); the rest of the walls are formed as drawn
      if (sub) sub.rest.forEach(function (q) {
        var hz = Math.abs(q.y2 - q.y1) < 1, a = hz ? Math.min(q.x1, q.x2) : Math.min(q.y1, q.y2), c = hz ? Math.max(q.x1, q.x2) : Math.max(q.y1, q.y2), o = hz ? q.y1 : q.x1;
        var sd = sides.filter(function (z) { return hz ? (z[1] === z[3] && Math.abs(z[1] - o) <= q.t / 2 + 1) : (z[0] === z[2] && Math.abs(z[0] - o) <= q.t / 2 + 1); })[0];
        if (!sd) return;
        if (hz) { var lo = Math.min(sd[0], sd[2], a), hi = Math.max(sd[0], sd[2], c); if (sd[0] < sd[2]) { sd[0] = lo; sd[2] = hi; } else { sd[0] = hi; sd[2] = lo; } }
        else { var lo2 = Math.min(sd[1], sd[3], a), hi2 = Math.max(sd[1], sd[3], c); if (sd[1] < sd[3]) { sd[1] = lo2; sd[3] = hi2; } else { sd[1] = hi2; sd[3] = lo2; } }
      });
      // the corners where a side was run on are now T-walls: move the other side's end onto the face
      sides.forEach(function (q) {
        core.walls.push({ id: 'W' + (S.nextId++), x1: q[0], y1: q[1], x2: q[2], y2: q[3], t: q[4], h: cb.h, cat: 'core', coreBox: true });
      });
      if (!S.cores) S.cores = [];
      S.cores.push(core);
      done++;
    }
    if (!quiet) {
      changed();
      flash(done ? done + ' core' + (done > 1 ? 's' : '') + ' closed as box' + (done > 1 ? 'es' : '') + ': see the Formwork tab (formed inside and outside, across the openings)' : 'No core could be closed (needs walls on at least 3 sides of a rectangle)');
    }
    return done;
  }
  function deleteSel() {
    if (!U.sel) return;
    pushUndo();
    var k = (S.cores || []).filter(function (k) { return k.walls.some(function (w) { return w.id === U.sel; }); })[0];
    if (k) S.cores = S.cores.filter(function (x) { return x !== k; }); // deleting a box wall reopens the core
    S.walls = S.walls.filter(function (w) { return w.id !== U.sel; });
    S.columns = (S.columns || []).filter(function (c) { return c.id !== U.sel; });
    (S.cores || []).forEach(function (k) { k.absW = k.absW.filter(function (id) { return id !== U.sel; }); k.absC = k.absC.filter(function (id) { return id !== U.sel; }); });
    U.sel = null; changed();
  }
  function selectAt(sx, sy) {
    var p = S2W(sx, sy), best = null, bd = Infinity;
    viewWalls().forEach(function (w) {
      var a = { x: w.x1, y: w.y1 }, b = { x: w.x2, y: w.y2 };
      var L2 = Math.pow(dist(a, b), 2), t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L2));
      var d = dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }) - w.t / 2;
      if (d < bd) { bd = d; best = w; }
    });
    // bulkheads sit just past the wall end: clicking one selects its wall
    if (VR()) VR().walls.forEach(function (rw) {
      (rw.bulkheads || []).forEach(function (bk) {
        var c = { x: bk.p.x + bk.d.x * 3, y: bk.p.y + bk.d.y * 3 };
        var d = dist(p, c) - bk.w / 2;
        if (d < bd) { bd = d; best = wallById(rw.id); }
      });
    });
    viewWalls().forEach(function (w) {
      (w.pilasters || []).forEach(function (pl) {
        var F = wallFrame(w), side = pl.side === -1 ? -1 : 1;
        var c = { x: F.p1.x + F.d.x * pl.pos + F.n.x * side * (w.t / 2 + pl.d / 2), y: F.p1.y + F.d.y * pl.pos + F.n.y * side * (w.t / 2 + pl.d / 2) };
        var d = dist(p, c) - Math.max(pl.w, pl.d) / 2;
        if (d < bd) { bd = d; best = w; }
      });
    });
    viewCols().forEach(function (c) {
      var d = Math.max(Math.abs(p.x - c.x) - c.a / 2, Math.abs(p.y - c.y) - c.b / 2) - 6;
      if (d < bd) { bd = d; best = c; }
    });
    U.sel = best && bd < 14 / U.view.s ? best.id : null;
    renderAll();
  }
  function applyLength() {
    var w = wallById(U.sel); if (!w) return;
    var L = parseLen($('sel-len').value, 'ft');
    if (!(L > 1)) { renderSide(); return; }
    var L0 = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (Math.abs(L - L0) < 0.01) return;
    pushUndo();
    var nx = w.x1 + (w.x2 - w.x1) / L0 * L, ny = w.y1 + (w.y2 - w.y1) / L0 * L;
    var ox = w.x2, oy = w.y2;
    // drag connected endpoints along
    S.walls.forEach(function (o) {
      if (o === w) return;
      if (Math.hypot(o.x1 - ox, o.y1 - oy) < 0.5) { o.x1 = nx; o.y1 = ny; }
      if (Math.hypot(o.x2 - ox, o.y2 - oy) < 0.5) { o.x2 = nx; o.y2 = ny; }
    });
    w.x2 = nx; w.y2 = ny;
    changed();
  }
  function applyProp(key, id, unit) {
    var w = wallById(U.sel); if (!w) return;
    var v = parseLen($(id).value, unit);
    if (!(v > 0) || Math.abs(v - w[key]) < 0.001) { renderSide(); return; }
    pushUndo(); w[key] = v; changed();
  }

  function example() {
    pushUndo();
    S.walls = []; S.nextId = 1; S.name = 'Example: basement + retaining wall';
    $('proj-name').value = S.name;
    var t = 8, h = 108, off = t / 2;
    var P = [[0, 0], [40 * 12, 0], [40 * 12, 28 * 12], [0, 28 * 12]].map(function (p) { return { x: p[0] + (p[0] ? -off : off), y: p[1] + (p[1] ? -off : off) }; });
    for (var i = 0; i < 4; i++) newWall(P[i], P[(i + 1) % 4], t, h);
    newWall({ x: 52 * 12, y: 6 }, { x: 52 * 12 + 32 * 12 + 6, y: 6 }, 12, 12 * 12);
    S.walls[0].pilasters = [{ pos: 20 * 12, side: 1, w: 24, d: 12 }];
    S.columns = [{ id: 'C' + (S.nextId++), x: 20 * 12, y: 14 * 12, a: 18, b: 18, h: 108 }];
    U.sel = null; closeOverlays();
    setTab('formwork');
    changed(); fitView();
    flash('Example loaded: 5 walls, a pilaster and a column. Click a wall, pilaster or column to see its elevation.');
  }

  function bind() {
    bindPdf();
    bindCollapse();
    document.querySelectorAll('#tabs [data-tab]').forEach(function (b) { b.onclick = function () { setTab(b.dataset.tab); }; });
    document.querySelectorAll('[data-tool]').forEach(function (b) { b.onclick = function () { setTool(b.dataset.tool); }; });
    $('btn-ortho').onclick = function () { U.ortho = !U.ortho; this.classList.toggle('on', U.ortho); };
    $('btn-labels').onclick = function () { U.labels = !U.labels; this.classList.toggle('on', U.labels); renderAll(); };
    $('btn-del').onclick = deleteSel; $('sel-del').onclick = deleteSel;
    $('btn-example').onclick = example; $('btn-example2').onclick = example;
    $('zoom-in').onclick = function () { zoomAt(1.25); };
    $('zoom-out').onclick = function () { zoomAt(0.8); };
    $('zoom-fit').onclick = fitView;
    $('btn-undo').onclick = undo; $('btn-redo').onclick = redo;
    $('btn-csv').onclick = csvExport; $('btn-csv2').onclick = csvExport;
    var doPrint = function () { setTab('material'); renderMaterial(); setTimeout(function () { window.print(); }, 50); };
    $('btn-print').onclick = doPrint; $('btn-print2').onclick = doPrint;
    $('btn-save').onclick = function () { download((S.name || 'project').replace(/[^\w\- ]+/g, '') + '.frami.json', JSON.stringify(S, null, 1), 'application/json'); };
    $('btn-open').onclick = function () { $('file-open').click(); };
    $('file-open').onchange = function () {
      var f = this.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { try { load(JSON.parse(rd.result)); closeOverlays(); } catch (e) { flash('Could not read that file'); } };
      rd.readAsText(f); this.value = '';
    };
    $('btn-new').onclick = function () { newProject(); if (undoStack.length) flash('New project started · Undo (Ctrl+Z) brings the old drawing back'); };
    $('btn-help').onclick = function () { $('help').classList.add('show'); };
    $('help-close').onclick = closeOverlays;
    $('w-new').onclick = function () { newProject(); closeOverlays(); };
    $('w-continue').onclick = function () { closeOverlays(); };
    $('w-open').onclick = function () { $('file-open').click(); };
    $('w-example').onclick = function () { closeOverlays(); example(); };
    $('proj-name').oninput = function () { S.name = this.value; save(); };
    $('set-pressure').onchange = function () { S.settings.pressure = +this.value; changed(); };
    $('set-wind').onchange = function () { S.settings.wind = +this.value; changed(); };
    $('set-stack').onchange = function () { S.settings.stacking = this.value; changed(); };
    $('set-walkway').onchange = function () { S.settings.walkway = this.value; changed(); };
    $('set-crane').onchange = function () { S.settings.crane = this.value; changed(); };
    $('set-colform').onchange = function () { pushUndo(); S.settings.colForm = this.value; changed(); };
    $('elev-close').onclick = function () { U.sel = null; renderAll(); };
    document.querySelectorAll('#seg-ref button').forEach(function (b) { b.onclick = function () { U.ref = b.dataset.ref; document.querySelectorAll('#seg-ref button').forEach(function (x) { x.classList.toggle('act', x === b); }); }; });
    document.querySelectorAll('#seg-rref button').forEach(function (b) { b.onclick = function () { U.rref = b.dataset.ref; document.querySelectorAll('#seg-rref button').forEach(function (x) { x.classList.toggle('act', x === b); }); }; });

    // wall panel inputs
    var setStart = function () {
      var x = parseLen($('in-x').value || '0', 'ft'), y = parseLen($('in-y').value || '0', 'ft');
      if (isNaN(x) || isNaN(y)) { flash('Enter X and Y'); return; }
      chainAdd({ x: x, y: y });
      setTimeout(function () { $('in-len').focus(); }, 0);
    };
    var setLen = function () {
      var L = parseLen($('in-len').value, 'ft');
      if (!(L > 0) || !U.chain) { flash('Enter a length, e.g. 24\'6'); return; }
      var last = U.chain.points[U.chain.points.length - 1];
      var c = U.snapped || { x: last.x + 1, y: last.y };
      var dx = c.x - last.x, dy = c.y - last.y, d = Math.hypot(dx, dy);
      if (d < 0.01) { dx = 1; dy = 0; d = 1; }
      if (orthoActive()) { if (Math.abs(dx) >= Math.abs(dy)) { dy = 0; dx = Math.sign(dx) || 1; } else { dx = 0; dy = Math.sign(dy); } d = 1; }
      var p = { x: last.x + dx / d * L, y: last.y + dy / d * L };
      p.x = Math.round(p.x * 16) / 16; p.y = Math.round(p.y * 16) / 16;
      $('in-len').value = '';
      chainAdd(p);
      U.snapped = p; renderOverlay();
    };
    $('btn-set').onclick = function () { if (U.chain) setLen(); else setStart(); };
    $('btn-endchain').onclick = endChain;
    ['in-x', 'in-y'].forEach(function (id) { $(id).onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); setStart(); } }; });
    $('in-len').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); setLen(); } else if (e.key === 'Escape') { this.blur(); endChain(); } };
    $('btn-rect-place').onclick = function () {
      var w = parseLen($('rin-w').value, 'ft'), d = parseLen($('rin-d').value, 'ft');
      var x = parseLen($('rin-x').value || '0', 'ft'), y = parseLen($('rin-y').value || '0', 'ft');
      if (!(w > 0 && d > 0) || isNaN(x) || isNaN(y)) { flash('Enter valid dimensions'); return; }
      placeRect({ x: x, y: y }, { x: x + w, y: y + d }); fitView();
    };
    // selected wall props
    var onEnterBlur = function (id, fn) { $(id).onchange = fn; $(id).onkeydown = function (e) { if (e.key === 'Enter') this.blur(); }; };
    onEnterBlur('sel-len', applyLength);
    onEnterBlur('sel-t', function () { applyProp('t', 'sel-t', 'in'); });
    onEnterBlur('sel-h', function () { applyProp('h', 'sel-h', 'ft'); });
    $('sel-reopen').onclick = function () {
      var k = coreOf(U.sel); if (!k) return; pushUndo();
      S.cores = S.cores.filter(function (x) { return x !== k; });
      if (!wallById(U.sel)) U.sel = null;
      changed(); flash('Core reopened: its walls are formed as drawn');
    };
    $('sel-closecore').onclick = function () {
      var g = groupOf(U.sel); if (!g) return;
      // any seed whose box takes in the selected wall (the wall itself may be a short piece between openings)
      closeCores([g].concat(coreSeeds()), false, g.ids.slice());
    };
    $('sel-closeall').onclick = function () { closeCores(coreSeeds()); };
    $('set-corecorner').onchange = function () { pushUndo(); S.settings.coreCorner = this.value; changed(); };
    $('sel-tocol').onclick = function () { var w = wallById(U.sel); if (w) convertToColumns([w]); };
    $('sel-tocol-all').onclick = function () { convertToColumns(isolatedColumnWalls()); };
    $('sel-cat').onchange = function () {
      // the walls as drawn that this choice applies to: the selected wall's structure, or, for a box wall of
      // a closed core, the walls that core was made from
      var k = coreOf(U.sel), ids = {};
      if (k) k.absW.forEach(function (id) { ids[id] = 1; });
      else {
        var gS = E.groupWalls(S.walls).filter(function (q) { return q.ids.indexOf(U.sel) >= 0; })[0] || groupOf(U.sel);
        if (!gS) return;
        gS.ids.forEach(function (id) { ids[id] = 1; });
      }
      pushUndo();
      var v = this.value === 'auto' ? undefined : this.value;
      S.walls.forEach(function (w) { if (ids[w.id]) { if (v) w.cat = v; else delete w.cat; } });
      // shearwalls and foundation walls are formed as drawn: any core box made from them is reopened
      if (v === 'shear' || v === 'foundation') {
        var n0 = (S.cores || []).length;
        S.cores = (S.cores || []).filter(function (c) { return !c.absW.some(function (id) { return ids[id]; }); });
        if (S.cores.length < n0) { if (!wallById(U.sel)) U.sel = Object.keys(ids)[0] || null; flash('Formed as drawn: the closed box was taken off'); }
      }
      changed();
    };
    $('mat-view').onchange = function () { U.matView = this.value; renderMaterial(); };
    $('mat-reuse').onchange = function () { U.colReuse = this.checked; renderMaterial(); };
    $('sel-formed').onchange = function () { var w = wallById(U.sel); if (!w) return; pushUndo(); w.formed = this.value === 'both' ? undefined : this.value; changed(); };
    onEnterBlur('col-a', function () { applyColProp('a', 'col-a', 'in'); });
    onEnterBlur('col-b', function () { applyColProp('b', 'col-b', 'in'); });
    onEnterBlur('col-h', function () { applyColProp('h', 'col-h', 'ft'); });
    $('col-form').onchange = function () { var c = colById(U.sel); if (!c) return; pushUndo(); c.form = this.value; changed(); };
    $('col-ch').onchange = function () { var c = colById(U.sel); if (!c) return; pushUndo(); c.chamfer = this.checked; changed(); };
    $('col-del').onclick = deleteSel;
    $('sheet-close').onclick = closeOverlays;
    $('sheet-prev').onclick = function () { openSheet(sheetIdx - 1); };
    $('sheet-next').onclick = function () { openSheet(sheetIdx + 1); };
    $('sheet-img').onclick = function () { this.classList.toggle('zoom'); };

    // canvas
    svg.addEventListener('mousemove', function (e) {
      var r = svg.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      if (U.pan) {
        U.view.ox = U.pan.ox + (e.clientX - U.pan.x); U.view.oy = U.pan.oy + (e.clientY - U.pan.y);
        U.pan.moved = U.pan.moved || Math.abs(e.clientX - U.pan.x) + Math.abs(e.clientY - U.pan.y) > 4;
        renderAll(); return;
      }
      U.shift = e.shiftKey; $('btn-ortho').classList.toggle('tmp', U.shift);
      U.cursor = S2W(sx, sy);
      var wantSnap = U.tab === 'structure' && (U.tool === 'wall' || U.tool === 'rect' || U.tool === 'column' || (U.tool === 'pdf' && P.calib));
      U.snapped = wantSnap ? snapPoint(U.cursor, U.tool === 'wall' && orthoActive()) : null;
      var cp = U.snapped || U.cursor;
      $('cursor-pos').textContent = 'X ' + fmt(cp.x) + '   Y ' + fmt(cp.y);
      renderOverlay();
    });
    svg.addEventListener('mousedown', function (e) {
      var r = svg.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      if (e.button === 1 || (e.button === 0 && (U.tab !== 'structure' || U.tool === 'select' || (U.tool === 'pdf' && !P.calib)))) {
        U.pan = { x: e.clientX, y: e.clientY, ox: U.view.ox, oy: U.view.oy, moved: false, sx: sx, sy: sy };
        svg.classList.add('pan'); e.preventDefault(); return;
      }
      if (e.button !== 0) return;
      if (U.tool === 'pdf' && P.calib) { calibClick(U.snapped || U.cursor); return; }
      if (U.tool === 'wall') { if (U.snapped) chainAdd({ x: U.snapped.x, y: U.snapped.y }); }
      else if (U.tool === 'column') { if (U.snapped) placeColumn({ x: U.snapped.x, y: U.snapped.y }); }
      else if (U.tool === 'pilaster') { placePilaster(U.cursor); }
      else if (U.tool === 'core') {
        if (!U.rectFirst) U.rectFirst = U.cursor;
        else { closeCoreInRect(U.rectFirst, U.cursor); U.rectFirst = null; }
        renderOverlay();
      }
      else if (U.tool === 'rect') {
        if (!U.rectFirst) U.rectFirst = U.snapped;
        else { placeRect(U.rectFirst, U.snapped); U.rectFirst = null; }
        renderOverlay();
      }
    });
    window.addEventListener('mouseup', function () {
      if (!U.pan) return;
      var p = U.pan; U.pan = null; svg.classList.remove('pan');
      if (!p.moved) selectAt(p.sx, p.sy);
    });
    svg.addEventListener('dblclick', function () { endChain(); });
    svg.addEventListener('contextmenu', function (e) { e.preventDefault(); endChain(); U.rectFirst = null; renderOverlay(); });
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = svg.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    window.addEventListener('resize', function () { renderAll(); });

    document.addEventListener('keydown', function (e) {
      var inInput = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
      if (e.key === 'Escape') {
        if (document.querySelector('.overlay.show')) { closeOverlays(); return; }
        endChain(); U.rectFirst = null; U.sel = null; if (P.calib) setCalib(false); renderAll(); return;
      }
      if (e.key === 'Shift' && !U.shift) { U.shift = true; $('btn-ortho').classList.add('tmp'); }
      if (inInput) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && U.sel) { e.preventDefault(); deleteSel(); return; }
      if (U.chain && /^[0-9.]$/.test(e.key)) { e.preventDefault(); var li = $('in-len'); li.value = e.key; li.focus(); }
    });
    document.addEventListener('keyup', function (e) { if (e.key === 'Shift') { U.shift = false; $('btn-ortho').classList.remove('tmp'); } });
  }
  function newProject() {
    if (S.walls.length || (S.columns || []).length) pushUndo();
    S = { name: 'New project', walls: [], columns: [], settings: { pressure: +$('set-pressure').value || 1000, wind: +$('set-wind').value || 10, stacking: $('set-stack').value || 'h', walkway: $('set-walkway').value || 'none', crane: $('set-crane').value || 'hand', colForm: $('set-colform').value || 'oc', coreCorner: $('set-corecorner').value || 'ic' }, nextId: S.nextId || 1 };
    $('proj-name').value = S.name; U.sel = null; U.chain = null;
    // a new project starts without a drawing: the old PDF is unloaded until a new one is loaded
    if (P.doc || P.img) removePdf();
    changed(); fitView(); setTab('structure'); setTool('wall');
  }
  function closeOverlays() { document.querySelectorAll('.overlay').forEach(function (o) { o.classList.remove('show'); }); }

  // ---------- init ----------
  function init() {
    bind();
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { saved = null; }
    if (saved && saved.walls && saved.walls.length) load(saved);
    else { $('w-continue').classList.add('hidden'); changed(); fitView(); }
    setTab('structure'); setTool('wall');
  }
  init();
  // exposed for testing
  window.FramiApp = { pdf: P, parseLen: parseLen, state: function () { return S; }, ui: U, example: example, setTab: setTab, setTool: setTool };
})();
