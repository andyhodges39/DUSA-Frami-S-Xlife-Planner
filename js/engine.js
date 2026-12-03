/* Frami S Xlife layout engine: walls in, panel layout + bill of materials out.
 * Units: inches. Walls are centerlines {id, x1, y1, x2, y2, t (thickness), h (pour height)}.
 */
(function (root) {
  'use strict';
  var C = root.FramiCatalog;
  var EPS = 0.5; // endpoint match tolerance (in)

  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
  function addv(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
  function mul(a, k) { return { x: a.x * k, y: a.y * k }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y; }
  function cross(a, b) { return a.x * b.y - a.y * b.x; }
  function len(a) { return Math.hypot(a.x, a.y); }
  function near(a, b) { return Math.hypot(a.x - b.x, a.y - b.y) <= EPS; }

  // Choose a vertical stack (bottom -> top) for a pour height.
  function chooseStack(h) {
    var best = null;
    C.STACKS.forEach(function (s) {
      var tot = s.reduce(function (a, b) { return a + b; }, 0);
      if (tot + 1e-6 < h) return;
      if (!best || tot < best.tot || (tot === best.tot && s.length < best.s.length)) best = { s: s, tot: tot };
    });
    return best ? best.s.slice() : null;
  }

  // Fill a straight run with panels (widest first) and a steel-filler closure.
  function fillRun(length, maxW) {
    var res = { items: [], gap: 0, warnings: [] };
    if (length <= 0.01) return res;
    var L = Math.round(length * 16) / 16;
    var base = Math.floor(L / 6 + 1e-9) * 6;
    var r = L - base;
    var rh = Math.round(r * 2) / 2;
    if (rh >= 6) { base += 6; rh = 0; }
    if (Math.abs(r - rh) > 0.01 && !(rh === 0 && r > 5.5)) res.gap = r - rh;
    var widths = C.PANEL_WIDTHS.filter(function (w) { return w <= maxW; });
    var rest = base;
    widths.forEach(function (w) {
      var k = Math.floor(rest / w + 1e-9);
      for (var i = 0; i < k; i++) res.items.push({ type: 'panel', w: w });
      rest -= k * w;
    });
    if (rh === 0.5) {
      res.gap += 0.5;
      res.warnings.push('1/2" closure cannot be made with steel fillers: use a job-built timber filler or adjust the wall length.');
    } else if (rh >= 1) {
      res.items.push({ type: 'filler', w: rh, combo: C.FILLER_COMBOS[rh].slice() });
    }
    return res;
  }

  function compute(walls, settings) {
    settings = settings || {};
    var pressure = settings.pressure || 1000;
    var wind = settings.wind || 10;
    var pc = C.PRESSURE_CLASSES.filter(function (p) { return p.psf === pressure; })[0] || C.PRESSURE_CLASSES[0];
    var maxW = pc.maxWidth;
    var out = { walls: [], corners: [], warnings: [], bom: {}, stats: {} };
    var bom = out.bom;
    function addB(key, n) { if (!n) return; bom[key] = (bom[key] || 0) + n; }
    function warn(msg, wallId) { out.warnings.push({ msg: msg, wall: wallId || null }); }

    // --- geometry prep ---
    var W = walls.filter(function (w) { return Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1; }).map(function (w) {
      var p1 = { x: w.x1, y: w.y1 }, p2 = { x: w.x2, y: w.y2 };
      var L = len(sub(p2, p1));
      var d = mul(sub(p2, p1), 1 / L);
      return { src: w, id: w.id, p1: p1, p2: p2, L: L, d: d, n: { x: -d.y, y: d.x }, t: w.t, h: w.h,
        ends: [{ type: 'free' }, { type: 'free' }] };
    });

    // --- connections at endpoints ---
    var nodes = [];
    W.forEach(function (w) {
      [0, 1].forEach(function (k) {
        var p = k === 0 ? w.p1 : w.p2;
        var node = nodes.filter(function (nd) { return near(nd.p, p); })[0];
        if (!node) { node = { p: p, refs: [] }; nodes.push(node); }
        node.refs.push({ w: w, k: k });
      });
    });
    nodes.forEach(function (nd) {
      if (nd.refs.length === 2) {
        var a = nd.refs[0], b = nd.refs[1];
        // outward directions from the node
        var da = a.k === 0 ? a.w.d : mul(a.w.d, -1);
        var db = b.k === 0 ? b.w.d : mul(b.w.d, -1);
        var c = Math.abs(cross(da, db)), dt = dot(da, db);
        if (c > 0.999) {
          var corner = { p: nd.p, walls: [a.w.id, b.w.id], t: Math.max(a.w.t, b.w.t), h: Math.max(a.w.h, b.w.h) };
          if (Math.abs(a.w.h - b.w.h) > 0.1) warn('Walls meeting at a corner have different heights: the corner uses the taller one.', a.w.id);
          if (Math.abs(a.w.t - b.w.t) > 0.1) warn('Walls meeting at a corner have different thicknesses: check the corner detail.', a.w.id);
          out.corners.push(corner);
          [[a, db, b.w.t], [b, da, a.w.t]].forEach(function (arr) {
            var r = arr[0], other = arr[1];
            // inside face is the one on the side the other wall leaves towards
            var leftInside = dot(other, r.w.n) > 0;
            r.w.ends[r.k] = { type: 'corner', leftInside: leftInside, tOther: arr[2], corner: corner };
          });
        } else if (dt < -0.999) {
          a.w.ends[a.k] = { type: 'joint' };
          b.w.ends[b.k] = { type: 'joint' };
        } else {
          warn('Corner at ' + Math.round(Math.acos(-dt) * 180 / Math.PI) + '° is not supported yet (only 90° corners). Treated as open ends.', a.w.id);
        }
      } else if (nd.refs.length > 2) {
        warn('More than two walls meet at one point: junctions are not supported yet.', nd.refs[0].w.id);
      }
    });
    // T-junction detection: endpoint on the interior of another wall
    W.forEach(function (w) {
      [w.p1, w.p2].forEach(function (p, k) {
        if (w.ends[k].type !== 'free') return;
        W.forEach(function (o) {
          if (o === w) return;
          var v = sub(p, o.p1), s = dot(v, o.d), dist = Math.abs(cross(o.d, v));
          if (s > EPS && s < o.L - EPS && dist <= o.t / 2 + EPS) {
            w.ends[k] = { type: 'tee', other: o.id };
            warn('T-junction found: wall junctions are not supported yet, the layout stops at the face of the other wall.', w.id);
          }
        });
      });
    });

    var totalArea = 0, panelCount = 0, totalLen = 0;

    // --- per wall layout ---
    W.forEach(function (w) {
      var stack = chooseStack(w.h);
      var res = { id: w.id, L: w.L, t: w.t, h: w.h, stack: stack, faces: [], warnings: [] };
      out.walls.push(res);
      totalLen += w.L;
      if (!stack) { warn('Wall height ' + C.fmtFI(w.h) + ' is above 27\'-0": not covered by the planner.', w.id); return; }
      if (w.t > 30) warn('Wall thickness ' + C.fmtFI(w.t) + ' is above 30": taper ties only cover 6" to 30".', w.id);
      if (w.t < 6) warn('Wall thickness ' + C.fmtFI(w.t) + ' is below 6": taper ties only cover 6" to 30".', w.id);
      var stackH = stack.reduce(function (a, b) { return a + b; }, 0);

      // faces: side +1 = left of direction, -1 = right
      [1, -1].forEach(function (side) {
        var ext = [0, 0], icAt = [false, false], ocAt = [false, false];
        [0, 1].forEach(function (k) {
          var e = w.ends[k];
          if (e.type === 'corner') {
            var inside = (side === 1) === e.leftInside;
            ext[k] = inside ? -e.tOther / 2 : e.tOther / 2;
            if (inside) icAt[k] = true; else ocAt[k] = true;
          } else if (e.type === 'tee') {
            var o = W.filter(function (x) { return x.id === e.other; })[0];
            ext[k] = -(o ? o.t / 2 : 0);
          }
        });
        var off = mul(w.n, side * w.t / 2);
        var a = addv(addv(w.p1, off), mul(w.d, -ext[0]));
        var b = addv(addv(w.p2, off), mul(w.d, ext[1]));
        var faceLen = w.L + ext[0] + ext[1];
        var runStart = icAt[0] ? 12 : 0;
        var runLen = faceLen - runStart - (icAt[1] ? 12 : 0);
        var fr = fillRun(runLen, maxW);
        fr.warnings.forEach(function (m) { warn(m, w.id); });
        if (fr.gap > 0.01) warn('Face ' + (side === 1 ? 'A' : 'B') + ': ' + C.fmtFI(fr.gap) + ' left open after panels and fillers.', w.id);
        if (runLen < -0.01) warn('Wall is too short for its corners.', w.id);
        var items = [];
        var x = 0;
        if (icAt[0]) { items.push({ type: 'ic', w: 12, x: 0 }); x = 12; }
        fr.items.forEach(function (it) { it.x = x; x += it.w; items.push(it); });
        if (icAt[1]) { items.push({ type: 'ic', w: 12, x: faceLen - 12 }); }
        res.faces.push({ side: side, name: side === 1 ? 'A' : 'B', a: a, b: b, len: faceLen, items: items, oc: ocAt, ic: icAt, n: mul(w.n, side) });
        totalArea += faceLen * w.h;

        // --- BOM for this face ---
        stack.forEach(function (hh, row) {
          var seq = items; // left to right
          seq.forEach(function (it, i) {
            if (it.type === 'panel') {
              addB('panel_' + it.w + 'x' + hh, 1); panelCount++;
              if (row > 0) addB('wedge', C.clampsPerHorizontalJoint(it.w));
            } else if (it.type === 'filler') {
              it.combo.forEach(function (fw) { addB('filler_' + fw + 'x' + hh, 1); addB('clip', 2); });
              addB('adjclamp', C.clampsPerVerticalJoint(hh));
              if (!(it.combo.length === 1 && it.combo[0] === 2)) addB('waling125', C.tieLevels(hh));
            }
            var nx = seq[i + 1];
            if (nx && it.type !== 'filler' && nx.type !== 'filler') addB('wedge', C.clampsPerVerticalJoint(hh));
          });
        });
      });

      // --- ties (through both faces: count once per wall) ---
      var ttKey = C.taperTieKey(w.t);
      var panelsMax = Math.max.apply(null, res.faces.map(function (f) {
        return f.items.filter(function (i) { return i.type !== 'filler'; }).length;
      }));
      var ties = 0;
      stack.forEach(function (hh) { ties += (panelsMax + 1) * C.tieLevels(hh); });
      if (ttKey) addB(ttKey, ties);
      addB('superplate', ties * 2);
      res.ties = ties;

      // --- plumbing accessories on one face (the longer one) ---
      var br = C.bracing(stackH, wind);
      var faceLen = Math.max.apply(null, res.faces.map(function (f) { return f.len; }));
      var nStruts = Math.max(2, Math.ceil(faceLen / br.influence));
      br.parts.forEach(function (p) { addB(p, nStruts); });
      var feet = nStruts * (br.parts.indexOf('pipebrace2240') >= 0 ? 2 : 1);
      addB('anchor', feet); addB('coil', feet);
      res.bracing = { label: br.label, count: nStruts, influence: br.influence };
    });

    // --- corners ---
    out.corners.forEach(function (c) {
      var stack = chooseStack(c.h);
      if (!stack) return;
      stack.forEach(function (hh, row) {
        addB('ic_' + hh, 1);
        addB('oc_' + hh, 1);
        var oc = C.outsideCornerClamps(hh, c.t);
        addB('clamp', oc.clamps);
        addB('clip', oc.clips);
        if (row > 0) addB('wedge', 2);
      });
    });

    // --- stats ---
    var weight = 0;
    Object.keys(bom).forEach(function (k) { weight += bom[k] * C.ARTICLES[k].lbs; });
    out.stats = { walls: W.length, wallLength: totalLen, formArea: totalArea / 144, panels: panelCount, corners: out.corners.length, weight: weight, maxPanelWidth: maxW };
    return out;
  }

  function bomRows(bom) {
    var order = ['panel_', 'ic_', 'oc_', 'filler_', 'wedge', 'clamp', 'adjclamp', 'clip', 'waling', 'tt', 'superplate', 'strut', 'propshoe', 'pipe', 'speed', 'bracinghead', 'anchor', 'coil'];
    function rank(k) { for (var i = 0; i < order.length; i++) if (k.indexOf(order[i]) === 0) return i; return 99; }
    return Object.keys(bom).sort(function (a, b) {
      var r = rank(a) - rank(b);
      if (r) return r;
      return C.ARTICLES[a].art < C.ARTICLES[b].art ? -1 : 1;
    }).map(function (k) {
      var a = C.ARTICLES[k];
      return { key: k, art: a.art, name: a.name, qty: bom[k], lbs: a.lbs, total: bom[k] * a.lbs };
    });
  }

  root.FramiEngine = { compute: compute, chooseStack: chooseStack, fillRun: fillRun, bomRows: bomRows };
})(typeof window !== 'undefined' ? window : globalThis);
