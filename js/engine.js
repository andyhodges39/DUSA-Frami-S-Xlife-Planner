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

  // Choose a stack (bottom -> top) for a pour height.
  // Returns an array of row heights with .orient = ['v'|'h', ...].
  // mode 'h' (default): walls over 9'-0" use upright 9' panels plus horizontal bands of panels laid
  // on their side (e.g. 12' = 9' upright + 3'x9' laid horizontally: "3 up, 1 down"), see pp. 25, 54-55.
  function chooseStack(h, mode, maxW) {
    maxW = maxW || 36;
    if (mode !== 'v' && h > 108 + 1e-6) {
      var bandMax = Math.min(36, maxW);
      for (var k9 = Math.floor(h / 108 - 1e-9); k9 <= 3; k9++) {
        var rows = [], orient = [];
        for (var i = 0; i < k9; i++) { rows.push(108); orient.push('v'); }
        var rem = h - 108 * k9;
        if (rem <= 1e-6) { rows.orient = orient; return rows; }
        if (rem > 2 * bandMax + 1e-6) continue; // at most two bands, otherwise add a 9' row
        while (rem > 1e-6) {
          var b = Math.min(bandMax, Math.ceil(rem / 6 - 1e-9) * 6);
          rows.push(b); orient.push('h'); rem -= b;
        }
        rows.orient = orient; return rows;
      }
      return null;
    }
    var best = null;
    C.STACKS.forEach(function (s) {
      var tot = s.reduce(function (a, b) { return a + b; }, 0);
      if (tot + 1e-6 < h) return;
      if (!best || tot < best.tot || (tot === best.tot && s.length < best.s.length)) best = { s: s, tot: tot };
    });
    if (!best) return null;
    var r = best.s.slice(); r.orient = r.map(function () { return 'v'; });
    return r;
  }

  // Lay a horizontal band of height b over the base row (items = base row pieces, no corners).
  // Panels laid on their side (b wide, 9'/6'/4'/3' long) go where their ends line up with joints
  // below ("3 up, 1 down"). Where no laid panel fits, upright 3' panels of the same width are
  // stacked on the panel below. A filler column below simply continues up (no extra filler here).
  function bandRun(baseItems, b) {
    var out = [], i = 0;
    while (i < baseItems.length) {
      var it = baseItems[i];
      if (it.type === 'filler') { out.push({ type: 'filler', w: it.w, cont: true }); i++; continue; }
      var placed = false;
      for (var li = 0; li < 4 && !placed; li++) {
        var L = [108, 72, 48, 36][li], sum = 0, j = i;
        while (j < baseItems.length && baseItems[j].type === 'panel' && sum < L - 1e-6) { sum += baseItems[j].w; j++; }
        if (Math.abs(sum - L) < 1e-6) { out.push({ type: 'hpanel', w: L, b: b }); i = j; placed = true; }
      }
      if (!placed) { out.push({ type: 'panel', w: it.w, up: true }); i++; }
    }
    return out;
  }

  // Fill a straight run with panels (widest first) and a job-built filler block for the rest.
  // Filler blocks are cut to the exact width, so any closure under 6" can be made.
  function fillRun(length, maxW) {
    var res = { items: [], gap: 0, warnings: [] };
    if (length <= 0.01) return res;
    var L = Math.round(length * 16) / 16;
    var base = Math.floor(L / 6 + 1e-9) * 6;
    var r = Math.round((L - base) * 16) / 16;
    var widths = C.PANEL_WIDTHS.filter(function (w) { return w <= maxW; });
    var rest = base;
    widths.forEach(function (w) {
      var k = Math.floor(rest / w + 1e-9);
      for (var i = 0; i < k; i++) res.items.push({ type: 'panel', w: w });
      rest -= k * w;
    });
    if (r > 0.01) {
      if (r < 1) res.warnings.push('Filler block only ' + C.fmtFI(r) + ' wide: consider shimming instead, or adjust the wall length.');
      res.items.push({ type: 'filler', w: r });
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
      var stack = chooseStack(w.h, settings.stacking, maxW);
      var res = { id: w.id, L: w.L, t: w.t, h: w.h, stack: stack, orient: stack ? stack.orient : null, faces: [], warnings: [] };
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
        // rows: upright rows reuse the base layout; horizontal bands get their own
        var rows = stack.map(function (hh, row) {
          if (stack.orient[row] !== 'h') return items;
          var bi = [], bx = 0;
          if (icAt[0]) { bi.push({ type: 'ic', w: 12, x: 0 }); bx = 12; }
          bandRun(items.filter(function (it) { return it.type !== 'ic'; }), hh).forEach(function (it) { it.x = bx; bx += it.w; bi.push(it); });
          if (icAt[1]) bi.push({ type: 'ic', w: 12, x: faceLen - 12 });
          return bi;
        });
        res.faces.push({ side: side, name: side === 1 ? 'A' : 'B', a: a, b: b, len: faceLen, items: items, rows: rows, oc: ocAt, ic: icAt, n: mul(w.n, side) });
        totalArea += faceLen * w.h;

        var special = [0, 1].map(function (k) { return w.ends[k].type === 'corner' || w.ends[k].type === 'free'; });
        // --- BOM for this face ---
        stack.forEach(function (hh, row) {
          var seq = rows[row]; // left to right
          var band = stack.orient[row] === 'h';
          var ph = band ? 36 : hh; // upright pieces in a band are 3' panels
          seq.forEach(function (it, i) {
            if (it.type === 'hpanel') {
              // panel laid on its side: catalog size is b (width) x length
              addB('panel_' + it.b + 'x' + it.w, 1); panelCount++;
              addB('wedge', C.clampsPerVerticalJoint(it.w)); // long edge onto the row below
            } else if (it.type === 'panel') {
              addB('panel_' + it.w + 'x' + ph, 1); panelCount++;
              if (row > 0) addB('wedge', C.clampsPerHorizontalJoint(it.w));
            } else if (band && it.type === 'filler') {
              // filler column continues up from the row below: walings only
              addB('waling125', 1); addB('wedge', 2);
            } else if (it.type === 'filler') {
              // job-built filler block, bridged by Frami universal walings fixed with wedge clamps.
              // One block per column: it runs up through any horizontal bands above.
              var colH = hh;
              for (var rr = row + 1; rr < stack.length && stack.orient[rr] === 'h'; rr++) colH += stack[rr];
              addB(C.fillerBlockKey(it.w, colH), 1);
              var nWal = C.clampsPerVerticalJoint(hh);
              addB('waling125', nWal);
              addB('wedge', nWal * 2);
            }
            var nx = seq[i + 1];
            if (nx && it.type !== 'filler' && nx.type !== 'filler') {
              var xj = it.x + it.w;
              // Standards sheet A010: vertical joints within 6'-0" of a corner or bulkhead get one extra clamp on 6' and 9' panels
              var near = (special[0] && xj <= 72 + 0.01) || (special[1] && faceLen - xj <= 72 + 0.01);
              addB('wedge', band ? C.clampsPerHorizontalJoint(hh) : C.clampsPerVerticalJoint(hh) + (near && hh >= 72 ? 1 : 0));
            }
          });
        });
      });

      // --- bulkheads (stop ends) at open wall ends: panel across the end + stop-end waler ties (p. 48) ---
      res.bulkheads = [];
      [0, 1].forEach(function (k) {
        if (w.ends[k].type !== 'free') return;
        var wb = C.PANEL_WIDTHS.slice().reverse().filter(function (pw) { return pw >= w.t - 0.01 && pw <= maxW; })[0];
        if (!wb) { warn('Open end: wall is too thick for a bulkhead panel; form the bulkhead by other means.', w.id); return; }
        var tieOk = w.t >= 6 - 0.01 && w.t <= 18 + 0.01;
        if (!tieOk) warn('Open end: stop-end waler ties 15-45cm cover walls 6" to 18" thick. Use universal walings or an outside-corner bulkhead here (not yet in the planner).', w.id);
        var bRows = [];
        stack.forEach(function (hh, row) {
          var ph = stack.orient[row] === 'h' ? 36 : hh;
          if (stack.orient[row] === 'h' && row > 0 && stack.orient[row - 1] === 'h') return; // one 3' panel covers stacked bands
          addB('panel_' + wb + 'x' + ph, 1); panelCount++;
          if (row > 0) addB('wedge', C.clampsPerHorizontalJoint(wb));
          var nt = tieOk ? (stack.length === 1 && ph === 36 ? 2 : C.stopEndTies(ph)) : 0;
          addB('stopend', nt);
          bRows.push({ h: ph, ties: nt });
        });
        res.bulkheads.push({ end: k, w: wb, p: k === 0 ? w.p1 : w.p2, d: k === 0 ? mul(w.d, -1) : w.d, n: w.n, t: w.t, rows: bRows });
      });

      // --- ties (through both faces: count once per wall) ---
      var ttKey = C.taperTieKey(w.t);
      var ties = 0;
      stack.forEach(function (hh, row) {
        ties += Math.max.apply(null, res.faces.map(function (f) {
          var seq = f.rows[row];
          if (stack.orient[row] !== 'h') return (seq.filter(function (i) { return i.type !== 'filler'; }).length + 1) * C.tieLevels(hh);
          // horizontal panels: 9'/6' long = 2 ties, 4'/3' long = 1 (2 in the first and last panel), p. 91
          var n = 0, hp = seq.filter(function (i) { return i.type === 'hpanel'; });
          hp.forEach(function (i, k) { n += i.w >= 72 ? 2 : (k === 0 || k === hp.length - 1) ? 2 : 1; });
          return n + seq.filter(function (i) { return i.type === 'panel' || i.type === 'filler'; }).length;
        }));
      });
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
      var stack = chooseStack(c.h, settings.stacking, maxW);
      if (!stack) return;
      stack.forEach(function (hh, row) {
        if (stack.orient[row] === 'h') hh = 36; // 3' corners in horizontal bands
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
    var order = ['panel_', 'ic_', 'oc_', 'fb_', 'wedge', 'clamp', 'adjclamp', 'clip', 'waling', 'stopend', 'tt', 'superplate', 'strut', 'propshoe', 'pipe', 'speed', 'bracinghead', 'anchor', 'coil'];
    function rank(k) { for (var i = 0; i < order.length; i++) if (k.indexOf(order[i]) === 0) return i; return 99; }
    return Object.keys(bom).sort(function (a, b) {
      var r = rank(a) - rank(b);
      if (r) return r;
      var A1 = C.ARTICLES[a], B1 = C.ARTICLES[b];
      if (A1.sort != null && B1.sort != null) return B1.sort - A1.sort;
      return A1.art < B1.art ? -1 : 1;
    }).map(function (k) {
      var a = C.ARTICLES[k];
      return { key: k, art: a.art, name: a.name, qty: bom[k], lbs: a.lbs, total: bom[k] * a.lbs };
    });
  }

  root.FramiEngine = { compute: compute, chooseStack: chooseStack, bandRun: bandRun, fillRun: fillRun, bomRows: bomRows };
})(typeof window !== 'undefined' ? window : globalThis);
