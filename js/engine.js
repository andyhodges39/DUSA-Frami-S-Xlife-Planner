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
      if (it.type === 'filler') { out.push({ type: 'filler', w: it.w, cont: true, x: it.x }); i++; continue; }
      if (it.type !== 'panel') { out.push(it); i++; continue; } // corners, stems, bulkheads
      var placed = false;
      for (var li = 0; li < 4 && !placed; li++) {
        var L = [108, 72, 48, 36][li], sum = 0, j = i;
        while (j < baseItems.length && baseItems[j].type === 'panel' && sum < L - 1e-6) { sum += baseItems[j].w; j++; }
        if (Math.abs(sum - L) < 1e-6) { out.push({ type: 'hpanel', w: L, b: b, x: it.x }); i = j; placed = true; }
      }
      if (!placed) { out.push({ type: 'panel', w: it.w, up: true, x: it.x }); i++; }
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

  // intersection of p + d*u with q + e*v: returns u (or null when parallel)
  function lineParam(p, d, q, e) {
    var den = cross(d, e);
    if (Math.abs(den) < 1e-9) return null;
    return cross(sub(q, p), e) / den;
  }
  function sgn(v) { return v >= 0 ? 1 : -1; }

  function compute(walls, settings, columns) {
    settings = settings || {};
    var pressure = settings.pressure || 1000;
    var wind = settings.wind || 10;
    var pc = C.PRESSURE_CLASSES.filter(function (p) { return p.psf === pressure; })[0] || C.PRESSURE_CLASSES[0];
    var maxW = pc.maxWidth;
    var out = { walls: [], corners: [], tees: [], columns: [], warnings: [], bom: {}, stats: {} };
    var bom = out.bom;
    function addB(key, n) { if (!n) return; bom[key] = (bom[key] || 0) + n; }
    function warn(msg, wallId) { out.warnings.push({ msg: msg, wall: wallId || null }); }
    var widths = C.PANEL_WIDTHS.filter(function (w) { return w <= maxW; });
    function largestPanel(limit) { return widths.filter(function (w) { return w <= limit + 1e-6; })[0] || 0; }

    // --- geometry prep ---
    var W = walls.filter(function (w) { return Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1; }).map(function (w) {
      var p1 = { x: w.x1, y: w.y1 }, p2 = { x: w.x2, y: w.y2 };
      var L = len(sub(p2, p1));
      var d = mul(sub(p2, p1), 1 / L);
      return { src: w, id: w.id, p1: p1, p2: p2, L: L, d: d, n: { x: -d.y, y: d.x }, t: w.t, h: w.h,
        ends: [{ type: 'free' }, { type: 'free' }], junctions: [],
        formed: w.formed === 'A' || w.formed === 'B' ? w.formed : 'both', endMode: w.endMode || ['bulk', 'bulk'], pil: w.pilasters || [] };
    });
    function byId(id) { return W.filter(function (x) { return x.id === id; })[0]; }
    // walls of a core (C-shape, box ...): their inside corners can be bias-cut timber instead of Xlife inside corners
    var biasCore = settings.coreCorner === 'bias';
    groupWalls(walls).forEach(function (g) { if (g.kind === 'core') g.ids.forEach(function (id) { var x = byId(id); if (x) x.core = true; }); });

    // --- corners and straight joints at shared endpoints ---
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
      if (nd.refs.length > 2) { warn('More than two walls meet at one point: not supported, treated as open ends.', nd.refs[0].w.id); return; }
      if (nd.refs.length !== 2) return;
      var a = nd.refs[0], b = nd.refs[1];
      var da = a.k === 0 ? a.w.d : mul(a.w.d, -1), db = b.k === 0 ? b.w.d : mul(b.w.d, -1);
      var ang = Math.acos(Math.max(-1, Math.min(1, dot(da, db)))) * 180 / Math.PI;
      if (ang > 179) { a.w.ends[a.k] = { type: 'joint' }; b.w.ends[b.k] = { type: 'joint' }; return; }
      if (ang < 59.5) { warn('Corner of ' + Math.round(ang) + '° is sharper than 60°: hinged corners go down to 60° only. Treated as open ends.', a.w.id); return; }
      var kind = Math.abs(ang - 90) < 1 ? '90' : ang < 135 ? 'hinged' : 'hinged2';
      var corner = { p: nd.p, walls: [a.w.id, b.w.id], t: Math.max(a.w.t, b.w.t), h: Math.max(a.w.h, b.w.h), kind: kind, angle: ang, bias: biasCore && kind === '90' && a.w.core && b.w.core };
      if (Math.abs(a.w.h - b.w.h) > 0.1) warn('Walls meeting at a corner have different heights: the corner uses the taller one.', a.w.id);
      if (Math.abs(a.w.t - b.w.t) > 0.1) warn('Walls meeting at a corner have different thicknesses: check the corner detail.', a.w.id);
      if (kind === '90' && corner.t > 30) warn('90° corner on a wall over 30" thick: not covered by the System Standards (A011).', a.w.id);
      out.corners.push(corner);
      [[a, da, b, db], [b, db, a, da]].forEach(function (q) {
        var r = q[0], rOut = q[1], o = q[2], oOut = q[3];
        var insideSide = sgn(dot(oOut, r.w.n));
        var nIn = mul(r.w.n, insideSide), mIn = mul(o.w.n, sgn(dot(rOut, o.w.n)));
        var P = nd.p;
        var uIn = lineParam(addv(P, mul(nIn, r.w.t / 2)), rOut, addv(P, mul(mIn, o.w.t / 2)), oOut);
        var uOut = lineParam(addv(P, mul(nIn, -r.w.t / 2)), rOut, addv(P, mul(mIn, -o.w.t / 2)), oOut);
        r.w.ends[r.k] = { type: 'corner', kind: kind, insideSide: insideSide, extIn: -uIn, extOut: -uOut, corner: corner };
      });
    });

    // --- T-walls: a free wall end on the face of another wall (System Standards A014) ---
    W.forEach(function (w) {
      [0, 1].forEach(function (k) {
        if (w.ends[k].type !== 'free') return;
        var P = k === 0 ? w.p1 : w.p2, rOut = k === 0 ? w.d : mul(w.d, -1);
        W.forEach(function (o) {
          if (o === w || w.ends[k].type !== 'free') return;
          var v = sub(P, o.p1), s = dot(v, o.d), dd = Math.abs(cross(o.d, v));
          if (!(s > EPS && s < o.L - EPS && dd <= o.t / 2 + EPS)) return;
          var side = sgn(dot(rOut, o.n));
          var q = addv(o.p1, mul(o.n, side * o.t / 2));
          var ext = {};
          [1, -1].forEach(function (fs) {
            var u = lineParam(addv(P, mul(w.n, fs * w.t / 2)), rOut, q, o.d);
            ext[fs] = u == null ? -o.t / 2 : -u;
          });
          if (Math.abs(dot(rOut, o.d)) > 0.02) warn('T-wall meets at an angle: the System Standards T-wall details (A014) are for 90° junctions.', w.id);
          if (w.t > 30) warn('T-wall stem over 30" thick: not covered by A014.', w.id);
          var tee = { stem: w.id, through: o.id, s: s, t: w.t, h: w.h, side: side, p: P };
          w.ends[k] = { type: 'tee', other: o.id, ext: ext, tee: tee };
          o.junctions.push(tee);
          out.tees.push(tee);
        });
      });
    });

    // Fill a free stretch [x0, x1] of a face. Returns items with x.
    function fillInterval(x0, x1, leftKind, rightKind) {
      var items = [];
      var L = x1 - x0;
      if (L <= 0.01) return items;
      var fr = fillRun(L, maxW);
      fr.warnings.forEach(function (m) { items.warn = m; });
      // largest panels first out from each end, smaller ones toward the middle, so the runs from the two
      // corners meet mid-wall at the small panels and the one job-built filler. Both faces of a wall between
      // two corners get the same run, so their joints and ties line up across the wall.
      var pan = fr.items.filter(function (i) { return i.type !== 'filler'; }), fil = fr.items.filter(function (i) { return i.type === 'filler'; });
      var lft = [], rgt = [], sl = 0, sr = 0;
      pan.forEach(function (i) { if (sl <= sr) { lft.push(i); sl += i.w; } else { rgt.push(i); sr += i.w; } });
      var seq = lft.concat(fil, rgt.reverse());
      // panels next to a bulkhead must be 1'-0" min. (A016 detail 25C): keep fillers and 6" panels away from it
      if (rightKind === 'bulk' && seq.length > 1) {
        var big = seq.filter(function (i) { return i.type === 'panel' && i.w >= 12; });
        if (big.length) {
          var last = big[big.length - 1];
          seq = seq.filter(function (i) { return i !== last; }).concat([last]);
        }
      }
      if (leftKind === 'bulk' && seq.length > 1 && !(seq[0].type === 'panel' && seq[0].w >= 12)) {
        var b1 = seq.filter(function (i) { return i.type === 'panel' && i.w >= 12; })[0];
        if (b1) seq = [b1].concat(seq.filter(function (i) { return i !== b1; }));
      }
      var x = x0;
      seq.forEach(function (it) { it.x = x; x += it.w; items.push(it); });
      return items;
    }

    var totalArea = 0, panelCount = 0, totalLen = 0;

    // --- per wall layout ---
    W.forEach(function (w) {
      var one = w.formed !== 'both';
      var stack = chooseStack(w.h, one ? 'v' : settings.stacking, maxW);
      if (one && w.h <= 36 + 1e-6) {
        // single-sided up to 3'-0": panels laid down (A023 23A)
        stack = [widths.slice().reverse().filter(function (x) { return x + 1e-6 >= w.h; })[0] || 36]; stack.orient = ['h'];
      }
      var res = { id: w.id, L: w.L, t: w.t, h: w.h, stack: stack, orient: stack ? stack.orient : null, faces: [], warnings: [], bulkheads: [] };
      out.walls.push(res);
      totalLen += w.L;
      if (!stack) { warn('Wall height ' + C.fmtFI(w.h) + ' is above 27\'-0": not covered by the planner.', w.id); return; }
      res.formed = w.formed;
      w.pil.forEach(function (pl) {
        if ([12, 18, 24].indexOf(pl.w) < 0) warn('Pilaster width ' + C.fmtFI(pl.w) + ': the front panel is a Frami S Xlife panel 1\'-0", 1\'-6" or 2\'-0" wide (A013).', w.id);
        if (pl.d < 8 || pl.d > 24) warn('Pilaster depth ' + C.fmtFI(pl.d) + ': the pilaster panel covers 8" to 20" (21A) or up to 24" with outside corners (21C).', w.id);
        else if (pl.d <= 20 && Math.abs(pl.d / 2 - Math.round(pl.d / 2)) > 0.01) warn('Pilaster depth ' + C.fmtFI(pl.d) + ': pilaster panel holes are on a 2" grid (8" to 20", A013).', w.id);
        if (pl.pos - pl.w / 2 < 0 || pl.pos + pl.w / 2 > w.L) warn('Pilaster runs past the end of the wall.', w.id);
      });
      if (one && w.h > 72 + 1e-6) warn('Single-sided forming is covered up to 6\'-0" pour height (A023). Above that it must be designed separately.', w.id);
      if (w.t > 30) warn('Wall thickness ' + C.fmtFI(w.t) + ' is above 30": taper ties only cover 6" to 30".', w.id);
      if (w.t < 6) warn('Wall thickness ' + C.fmtFI(w.t) + ' is below 6": taper ties only cover 6" to 30".', w.id);
      var stackH = stack.reduce(function (a, b) { return a + b; }, 0);

      [1, -1].forEach(function (side) {
        if (one && (w.formed === 'A') !== (side === 1)) return;
        var ext = [0, 0], piece = [null, null], kinds = ['none', 'none'];
        [0, 1].forEach(function (k) {
          var e = w.ends[k];
          if (e.type === 'corner') {
            var inside = side === e.insideSide;
            ext[k] = inside ? e.extIn : e.extOut;
            if (e.kind === '90') piece[k] = inside ? (e.corner.bias ? { type: 'ic', w: C.biasLeg(), kind: 'bias' } : { type: 'ic', w: 12, kind: 'ic' }) : { type: 'oc', w: 0, kind: 'oc' };
            else if (e.kind === 'hinged') piece[k] = inside ? { type: 'ic', w: 9.625, kind: 'hi' } : { type: 'oc', w: 0, kind: 'ha' };
            else piece[k] = { type: 'ic', w: 9.625, kind: 'hi' };
            kinds[k] = piece[k].type === 'oc' ? (e.kind === '90' ? 'oc90' : 'oc') : 'corner';
          } else if (e.type === 'tee') {
            ext[k] = e.ext[side];
            piece[k] = { type: 'ic', w: 12, kind: 'ic', tee: true };
            kinds[k] = 'corner';
          } else if (e.type === 'free') {
            piece[k] = { type: 'bulk', w: 0 };
            kinds[k] = 'bulk';
          }
        });
        var off = mul(w.n, side * w.t / 2);
        var a = addv(addv(w.p1, off), mul(w.d, -ext[0]));
        var b = addv(addv(w.p2, off), mul(w.d, ext[1]));
        var faceLen = w.L + ext[0] + ext[1];
        // inside shaft face with bias-cut corners: Frami panel shoes at the bottom, every 6'-0" and
        // at least 2 per side (A021 detail 32)
        if ((piece[0] && piece[0].kind === 'bias') || (piece[1] && piece[1].kind === 'bias')) addB('bc_shoe', Math.max(2, Math.ceil(faceLen / 72 - 1e-6)));
        if (faceLen < 1) { warn('Wall is too short for its corners.', w.id); }

        // fixed pieces along the face
        var fixed = [];
        if (piece[0]) { piece[0].x = 0; fixed.push(piece[0]); }
        if (piece[1]) { piece[1].x = faceLen - piece[1].w; fixed.push(piece[1]); }
        w.junctions.forEach(function (j) {
          var pos = j.s + ext[0];
          if (j.side === side) {
            // stem side: inside corner, stem, inside corner (A014)
            fixed.push({ type: 'ic', w: 12, kind: 'ic', tee: true, x: pos - j.t / 2 - 12 });
            fixed.push({ type: 'gap', w: j.t, x: pos - j.t / 2 });
            fixed.push({ type: 'ic', w: 12, kind: 'ic', tee: true, x: pos + j.t / 2 });
          } else {
            // back face: panels spanning the stem + both inside corner legs, form ties at the corner locations (A014 22/22A)
            var B = j.t + 24, ps = [];
            var p1 = largestPanel(Math.min(36, B));
            ps.push(p1);
            if (j.t > 20) { var p2 = largestPanel(Math.min(18, B - p1)); if (p2) ps.push(p2); }
            var used = ps.reduce(function (s1, v) { return s1 + v; }, 0), f = (B - used) / 2;
            var x = pos - B / 2;
            if (f > 0.01) { fixed.push({ type: 'filler', w: f, x: x, back: true }); x += f; }
            ps.forEach(function (pw, i) { fixed.push({ type: 'panel', w: pw, x: x, back: true, teeHw: i === 0 ? j : null }); x += pw; });
            if (f > 0.01) fixed.push({ type: 'filler', w: f, x: x, back: true });
            if (f > 4.01 && j.t <= 20) warn('T-wall back face needs fillers over 4": check detail 22 on A014.', w.id);
          }
        });
        // pilasters on this face (A013): the run stops at the pilaster sides, pilaster panels + front panel form it
        w.pil.forEach(function (pl) {
          if ((pl.side === -1 ? -1 : 1) !== side) return;
          fixed.push({ type: 'pil', w: pl.w, d: pl.d, x: pl.pos + ext[0] - pl.w / 2, pil: pl });
        });
        fixed.sort(function (p, q) { return p.x - q.x; });

        // free stretches between fixed pieces
        var items = [], cur = 0, leftKind = kinds[0] === 'none' ? 'none' : kinds[0];
        var all = fixed.slice();
        all.forEach(function (fp, i) {
          if (fp.x > cur + 0.01) {
            var rk = fp === piece[1] ? kinds[1] : fp.type === 'pil' ? 'bulk' : 'corner';
            var x0 = cur, x1 = fp.x;
            // 90° outside corner: panel next to the corner sized so the first joint lines up with the inside corner (A011)
            if (leftKind === 'oc90' && x0 < 0.01) {
              var e0 = w.ends[0], T = (e0.corner.bias ? C.biasLeg() : 12) + e0.extOut - e0.extIn, P = largestPanel(Math.min(C.outsideCornerPanelMax(e0.corner.t), T));
              if (P && T <= x1 - x0 + 0.01) {
                items.push({ type: 'panel', w: P, x: x0 }); x0 += P;
                if (T - P > 0.01) { items.push({ type: 'filler', w: T - P, x: x0, corner: true }); x0 = T; }
              }
            }
            var tail = [];
            if (rk === 'oc90' && fp === piece[1]) {
              var e1 = w.ends[1], T1 = (e1.corner.bias ? C.biasLeg() : 12) + e1.extOut - e1.extIn, P1 = largestPanel(Math.min(C.outsideCornerPanelMax(e1.corner.t), T1));
              if (P1 && T1 <= x1 - x0 + 0.01) {
                if (T1 - P1 > 0.01) tail.push({ type: 'filler', w: T1 - P1, x: x1 - T1, corner: true });
                tail.push({ type: 'panel', w: P1, x: x1 - P1 });
                x1 -= T1;
              }
            }
            var fi = fillInterval(x0, x1, leftKind, tail.length ? 'oc90' : rk);
            if (fi.warn) warn(fi.warn, w.id);
            items = items.concat(fi, tail);
          } else if (fp.x < cur - 0.5) {
            warn('Wall is too short for its corners or T-walls: pieces overlap.', w.id);
          }
          items.push(fp);
          cur = Math.max(cur, fp.x + fp.w);
          leftKind = fp.type === 'oc' ? (fp.kind === 'oc' ? 'oc90' : 'oc') : (fp.type === 'bulk' || fp.type === 'pil') ? 'bulk' : 'corner';
        });
        if (cur < faceLen - 0.01) items = items.concat(fillInterval(cur, faceLen, leftKind, 'none'));

        // rows: upright rows reuse the base layout; horizontal bands get their own
        var rows = stack.map(function (hh, row) {
          if (stack.orient[row] !== 'h') return items;
          return bandRun(items, hh);
        });
        var ocFlags = [!!(piece[0] && piece[0].type === 'oc'), !!(piece[1] && piece[1].type === 'oc')];
        res.faces.push({ side: side, name: side === 1 ? 'A' : 'B', a: a, b: b, len: faceLen, items: items, rows: rows, oc: ocFlags, n: mul(w.n, side) });
        totalArea += faceLen * w.h;

        var special = [0, 1].map(function (k) { return w.ends[k].type !== 'joint'; });
        // --- BOM for this face ---
        var face = res.faces[res.faces.length - 1], pw = function (k) { return C.ARTICLES[k] ? C.ARTICLES[k].lbs : 0; };
        face.wt = 0;
        stack.forEach(function (hh, row) {
          var seq = rows[row];
          var band = stack.orient[row] === 'h';
          var ph = band ? 36 : hh;
          seq.forEach(function (it, i) {
            if (it.type === 'hpanel') {
              addB('panel_' + it.b + 'x' + it.w, 1); panelCount++; face.wt += pw('panel_' + it.b + 'x' + it.w);
              addB('wedge', C.clampsPerVerticalJoint(it.w));
            } else if (it.type === 'panel') {
              addB('panel_' + it.w + 'x' + ph, 1); panelCount++; face.wt += pw('panel_' + it.w + 'x' + ph);
              if (row > 0) addB('wedge', C.clampsPerHorizontalJoint(it.w));
              if (it.teeHw) {
                // back-face waling across the T-wall (A014): 0.70m waling up to 20", WS10 6'-0" up to 30"
                var nl = C.tieLevels(ph);
                if (it.teeHw.t <= 20) { addB('waling070', nl); addB('wedge', 2 * nl); }
                else { addB('ws10', nl); addB('fixbolt', 2 * nl); addB('superplate', 2 * nl); }
              }
            } else if (it.type === 'pil') {
              // pilaster (A013 detail 21): 2 pilaster panels + front Xlife panel bolted with fixing bolts + Super plates;
              // over 20" deep the front closes with outside corners instead (21C)
              if (band && row > 0 && stack.orient[row - 1] === 'h') return;
              var pp = band ? 36 : hh, fw = it.w, dep = it.d;
              addB('pil_' + pp, 2);
              if (C.ARTICLES['panel_' + fw + 'x' + pp]) { addB('panel_' + fw + 'x' + pp, 1); face.wt += pw('panel_' + fw + 'x' + pp); }
              if (dep <= 20) { addB('fixbolt', 2 * C.pilasterBolts(pp)); addB('superplate', 2 * C.pilasterBolts(pp)); }
              else { addB('oc_' + pp, 2); addB('clamp', 2 * C.outsideCornerClamps(pp, 0).clamps); }
              if (row > 0) addB('wedge', 4 + C.clampsPerHorizontalJoint(fw));
              face.wt += 2 * pw('pil_' + pp);
            } else if (it.type === 'filler') {
              if (band && it.cont) { addB('waling070', 1); addB('wedge', 2); }
              else {
                // job-built filler block, one per column through any bands above;
                // hardware per A008 detail 14R: Frami adjustable clamps + universal walings 0.70m + wedge clamps
                var colH = hh;
                for (var rr = row + 1; rr < stack.length && stack.orient[rr] === 'h'; rr++) colH += stack[rr];
                addB(C.fillerBlockKey(it.w, colH), 1);
                addB('adjclamp', C.clampsPerVerticalJoint(hh));
                addB('waling070', C.tieLevels(hh));
                addB('wedge', 2 * C.tieLevels(hh));
              }
            }
            var nx = seq[i + 1];
            var conn = function (q) { return q && (q.type === 'panel' || q.type === 'hpanel' || q.type === 'ic'); };
            if (conn(it) && conn(nx)) {
              var xj = it.x + it.w;
              // A010: vertical joints within 6'-0" of a corner or bulkhead get one extra clamp on 6' and 9' panels
              var near6 = (special[0] && xj <= 72 + 0.01) || (special[1] && faceLen - xj <= 72 + 0.01);
              addB('wedge', band ? C.clampsPerHorizontalJoint(hh) : C.clampsPerVerticalJoint(hh) + (near6 && hh >= 72 ? 1 : 0));
            }
          });
        });
      });

      // --- bulkheads at open wall ends (A016/A017) ---
      [0, 1].forEach(function (k) {
        if (w.ends[k].type !== 'free' || one) return;
        if (w.endMode[k] === 'overlap') {
          // overlap onto an existing wall (A018 27/27B): extra form ties next to the old concrete,
          // universal walings 1.25m with wedge clamps, horizontal water seal by others
          var oRows = [];
          stack.forEach(function (hh, row) {
            if (stack.orient[row] === 'h' && row > 0 && stack.orient[row - 1] === 'h') return;
            var ph = stack.orient[row] === 'h' ? 36 : hh, nt = C.overlapTies(ph), nl = C.tieLevels(ph);
            if (C.taperTieKey(w.t)) addB(C.taperTieKey(w.t), nt);
            addB('superplate', 2 * nt);
            addB('waling125', 2 * nl); addB('wedge', 4 * nl);
            oRows.push({ h: ph, ties: nt });
          });
          addB('seal', Math.ceil(2 * w.h / 12 + w.t / 12));
          res.overlaps = (res.overlaps || []).concat([{ end: k, rows: oRows }]);
          return;
        }
        var method = w.t <= 18 ? 'stopend' : w.t <= 30 ? 'walings' : null;
        if (!method) { warn('Open end on a wall over 30" thick: bulkhead not covered by the System Standards (A016).', w.id); return; }
        var bRows = [];
        stack.forEach(function (hh, row) {
          var ph = stack.orient[row] === 'h' ? 36 : hh;
          if (stack.orient[row] === 'h' && row > 0 && stack.orient[row - 1] === 'h') return;
          addB(C.lumberKey(w.t, ph), 1);
          var r = { h: ph, ties: 0, walings: 0 };
          if (method === 'stopend') {
            r.ties = stack.length === 1 && ph === 36 ? 2 : C.stopEndTies(ph);
            addB('stopend', r.ties);
          } else {
            var bw = C.bulkheadWalings(w.t);
            r.walings = Math.max(2, Math.ceil(bw.n * ph / 108));
            r.walingKey = bw.key;
            addB(bw.key, r.walings); addB('fixbolt', 2 * r.walings); addB('superplate', 2 * r.walings);
          }
          bRows.push(r);
        });
        res.bulkheads.push({ end: k, method: method, w: w.t, p: k === 0 ? w.p1 : w.p2, d: k === 0 ? mul(w.d, -1) : w.d, n: w.n, t: w.t, rows: bRows });
      });

      // --- ties (through both faces: count once per wall) ---
      var ttKey = C.taperTieKey(w.t);
      var ties = 0;
      stack.forEach(function (hh, row) {
        ties += Math.max.apply(null, res.faces.map(function (f) {
          var seq = f.rows[row];
          if (stack.orient[row] !== 'h') return (seq.filter(function (i) { return i.type === 'panel' || i.type === 'ic'; }).length + 1) * C.tieLevels(hh);
          var n = 0, hp = seq.filter(function (i) { return i.type === 'hpanel'; });
          hp.forEach(function (i, k) { n += i.w >= 72 ? 2 : (k === 0 || k === hp.length - 1) ? 2 : 1; });
          return n + seq.filter(function (i) { return i.type === 'panel' || i.type === 'filler'; }).length;
        }));
      });
      if (one) ties = 0;
      if (ttKey) addB(ttKey, ties);
      addB('superplate', ties * 2);
      res.ties = ties;

      // --- plumbing accessories on one face (the longer one): System Standards A005 ---
      var bi = res.faces[0].len >= (res.faces[1] ? res.faces[1].len : 0) ? 0 : 1;
      var bf = res.faces[bi], faceLen = bf.len;
      var br = one ? null : C.bracing(stackH, wind);
      if (one) {
        // single-sided (A023): struts + Frami bracing clips along the formed face, each anchored by the contractor
        var sf = res.faces[0], ss = C.singleSidedStrut(w.h), nS = 1, nClip = 0, sPos = [];
        sf.rows[0].forEach(function (it) {
          if (it.type === 'hpanel') { var k = it.w >= 108 ? 3 : it.w >= 72 ? 2 : 1; nS += k; nClip += k; }
          else if (it.type === 'panel') { nS += 1; nClip += 2; }
        });
        ss.parts.forEach(function (p) { addB(p, nS); });
        addB('bracingclip', nClip); addB('anchor', nS + nClip); addB('coil', nS + nClip);
        for (var q = 0; q < nS; q++) sPos.push(nS > 1 ? q * sf.len / (nS - 1) : sf.len / 2);
        res.bracing = { label: ss.label, count: nS, pipes: 0, influence: 0, face: 0, struts: sPos, pipePos: [], clips: nClip, single: true };
      }
      var spread = function (n) { var p = []; for (var q = 0; q < n; q++) p.push((q + 0.5) * faceLen / n); return p; };
      if (br) {
        // every gang-form needs at least 2 plumbing accessories (A005 safety note)
        var nStruts = Math.max(2, Math.ceil(faceLen / br.influence));
        br.parts.forEach(function (p) { addB(p, nStruts); });
        var nAnch = nStruts * br.anchors, nPipe = 0;
        if (br.pipe) {
          nPipe = Math.max(2, Math.ceil(faceLen / br.pipe.influence));
          br.pipe.parts.forEach(function (p) { addB(p, nPipe); });
          nAnch += nPipe * br.pipe.anchors;
        }
        addB('anchor', nAnch); addB('coil', nAnch);
        res.bracing = { label: br.label + (br.pipe ? ' + ' + br.pipe.label : ''), count: nStruts, pipes: nPipe, influence: br.influence,
          pipeInfluence: br.pipe ? br.pipe.influence : 0, face: bi, struts: spread(nStruts), pipePos: spread(nPipe), table: br.rowFt };
      }
      if (wind > 15) warn('Wind pressure over 15 psf: number and spacing of plumbing accessories must be determined separately (A005).', w.id);

      // --- working platform: Frami bracket 60 (A004 detail 1) ---
      var wk = settings.walkway || 'none';
      res.walkway = null;
      if (wk !== 'none') {
        var sp = C.walkwaySpacing(wk === 'one50' ? 50 : 25);
        var wfaces = wk === 'both25' ? res.faces.map(function (f, k) { return k; }) : [bi];
        var openEnds = w.ends.filter(function (e) { return e.type === 'free'; }).length;
        var brk = [];
        wfaces.forEach(function (k) {
          var fl = res.faces[k].len, nb = Math.ceil(fl / sp) + 1, pos = [];
          for (var q = 0; q < nb; q++) pos.push(Math.min(fl, q * fl / (nb - 1)));
          addB('bracket60', nb);
          addB('wk_plank', Math.ceil(2 * fl / 12)); addB('wk_rail', Math.ceil(fl / 12)); addB('wk_mid', Math.ceil(2 * fl / 12));
          addB('handrailclamp', 2 * openEnds); // sideguard across exposed platform ends
          brk.push({ face: k, pos: pos });
        });
        res.walkway = { spacing: sp, faces: brk };
        if (wk !== 'both25') warn('Walkway on one side only: make sure fall protection is provided on the other side (A004 fig. 2/3).', w.id);
      }

      // --- crane handling: gang width limited by 2 lifting hooks (UI p. 10, A022) ---
      if (settings.crane === 'crane') {
        var gw = Infinity;
        res.faces.forEach(function (f) {
          var byArea = C.GANG_MAX_SF * 144 / stackH;
          var byWt = f.wt > 0 ? 2 * C.HOOK_SWL_LBS / (f.wt / f.len) : Infinity;
          gw = Math.min(gw, byArea, byWt);
        });
        res.gangs = { maxW: Math.floor(gw / 6) * 6, count: res.faces.reduce(function (a, f) { return a + Math.ceil(f.len / Math.max(6, Math.floor(gw / 6) * 6)); }, 0) };
      }
    });
    if (settings.crane === 'crane' && W.length) { addB('liftinghook', 2); }

    // --- corners ---
    out.corners.forEach(function (c) {
      var stack = chooseStack(c.h, settings.stacking, maxW);
      if (!stack) return;
      stack.forEach(function (hh, row) {
        if (stack.orient[row] === 'h') { if (row > 0 && stack.orient[row - 1] === 'h') return; hh = 36; }
        if (c.kind === '90') {
          if (c.bias) {
            // Framax S bias-cut corner I (A021 32): clamps RU + profile adapters on the joints, tie-adapters at the tie levels
            var nRU = C.biasCornerClamps(hh);
            addB(C.biasCornerKey(hh), 1); addB('bc_ruclamp', nRU); addB('bc_profad', nRU);
            addB('bc_tiead', 2 * C.tieLevels(hh));
            if (row > 0) addB('bc_bolt', 2); // stacked corners: 2 hex bolts M16x45 + nuts at the joint (UI p. 40)
          } else addB('ic_' + hh, 1);
          addB('oc_' + hh, 1);
          var oc = C.outsideCornerClamps(hh, c.t);
          addB('clamp', oc.clamps); addB('clip', oc.clips);
          // A011 item E: universal waling 0.70m + wedge clamp over the outside corner closure
          addB('waling070', C.tieLevels(hh)); addB('wedge', 2 * C.tieLevels(hh));
        } else {
          var sides = c.kind === 'hinged2' ? 2 : 1;
          addB('hi_' + hh, sides);
          if (c.kind === 'hinged') addB('ha_' + hh, 1);
          addB('clamp', C.hingedClamps(hh, 36) * (c.kind === 'hinged2' ? 2 : 1));
          // A015 23C: universal walings at each hinged corner side (none on the inside below 120°)
          var nWal = C.hingedWalings(hh) * (c.kind === 'hinged' && c.angle < 120 ? 1 : 2);
          addB('waling125', nWal); addB('wedge', 2 * nWal);
        }
        if (row > 0) addB('wedge', 2);
      });
    });
    // inside shaft formwork with bias-cut corners is stripped and reset in one piece (UI p. 42, A021):
    // 4 Frami lifting hooks per shaft (max. 4,400 lbs per shaft unit); the lifting chain is not listed
    (function () {
      var par = {}, find = function (x) { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
      out.corners.forEach(function (c) {
        if (!c.bias) return;
        c.walls.forEach(function (id) { if (par[id] == null) par[id] = id; });
        par[find(c.walls[0])] = find(c.walls[1]);
      });
      var roots = {};
      Object.keys(par).forEach(function (id) { roots[find(id)] = 1; });
      var shafts = Object.keys(roots).length;
      // stripping spindles I with ratchet: one for every 2 bias-cut corners (moved from corner to corner)
      var nBias = out.corners.filter(function (c) { return c.bias; }).length;
      if (nBias) addB('bc_spindle', Math.ceil(nBias / 2));
      if (shafts) { addB('liftinghook', 4 * shafts); }
    })();

    // --- T-walls: two inside corners per junction (A014) ---
    out.tees.forEach(function (j) {
      var o = byId(j.through);
      var stack = chooseStack(Math.max(j.h, o ? o.h : 0), settings.stacking, maxW);
      if (!stack) return;
      stack.forEach(function (hh, row) {
        if (stack.orient[row] === 'h') { if (row > 0 && stack.orient[row - 1] === 'h') return; hh = 36; }
        addB('ic_' + hh, 2);
        if (row > 0) addB('wedge', 4);
      });
    });

    // --- columns (A020, A024) ---
    var colArea = 0;
    (columns || []).forEach(function (c) {
      var a = c.a, b = c.b, h = c.h, ft = Math.ceil(h / 12 - 1e-6);
      var rc = { id: c.id, x: c.x, y: c.y, a: a, b: b, h: h, method: null, rows: [], bracing: null };
      out.columns.push(rc);
      var even = function (v) { return Math.abs(v / 2 - Math.round(v / 2)) < 0.01; };
      // a column side = Xlife panels (largest first) + a filler block for any rest under 6", closed by outside corners
      var sideParts = function (sz) {
        var parts = [], rest = sz;
        C.PANEL_WIDTHS.forEach(function (pw) { while (rest >= pw - 1e-6) { parts.push({ w: pw }); rest -= pw; } });
        rest = Math.round(rest * 2) / 2;
        if (rest > 0) parts.push({ w: rest, filler: true });
        return parts;
      };
      var univOK = a <= 32 && b <= 32 && a >= 6 && b >= 6 && even(a) && even(b) && ft <= 18;
      var form = c.form && c.form !== 'auto' ? c.form : (settings.colForm || 'oc');
      if (form === 'univ' && univOK) rc.method = '29';
      else if (Math.min(a, b) >= 6) rc.method = '29A';
      if (!rc.method) {
        warn('Column ' + c.id + ' has a side under 6": too small for Xlife panels (A020).', null);
        return;
      }
      if (form === 'univ' && !univOK) warn('Column ' + c.id + ' (' + C.fmtFI(a) + ' x ' + C.fmtFI(b) + ', ' + C.fmtFI(h) + '): universal panels need sides 6" to 32" on the 2" grid and up to 18\'-0" (A020 29), so it is formed with panels + outside corners instead.', null);
      if (rc.method === '29A') {
        // Xlife panels (side width) + Frami S outside corners at all four corners (A020 29A)
        var pa = sideParts(a), pb = sideParts(b);
        rc.sides = { a: pa, b: pb };
        var std = [6, 12, 18, 24];
        if (std.indexOf(a) < 0 || std.indexOf(b) < 0 || h > 108 + 1e-6) warn('Column ' + c.id + ' (' + C.fmtFI(a) + ' x ' + C.fmtFI(b) + ', ' + C.fmtFI(h) + '): panels + outside corners outside the A020 29A table (single 6"-24" panel per side, up to 9\'-0"). Have Doka engineering check the clamping.', null);
        var st = chooseStack(h, 'v', 36) || [108, 108];
        st.forEach(function (hh, row) {
          [pa, pb].forEach(function (parts) {
            parts.forEach(function (pt) {
              if (pt.filler) { addB(C.fillerBlockKey(pt.w, hh), 2); addB('adjclamp', 2 * C.clampsPerVerticalJoint(hh)); }
              else { addB('panel_' + pt.w + 'x' + hh, 2); panelCount += 2; }
            });
            // panel-to-panel joints inside a side
            var joints = parts.filter(function (pt) { return !pt.filler; }).length - 1;
            if (joints > 0) addB('clamp', 2 * joints * C.clampsPerVerticalJoint(hh));
          });
          addB('oc_' + hh, 4);
          addB('clamp', C.COLUMN_29A.clamps[hh]);
          if (pa.concat(pb).some(function (pt) { return !pt.filler && pt.w >= 24; })) addB('clip', C.COLUMN_29A.clips[hh]);
          if (row > 0) addB('clamp', 8);
          rc.rows.push(hh);
        });
      } else {
        // four universal panels in a pinwheel, fixing bolts + Super plates at the hole grid
        var us = C.UNIV_STACKS[Math.max(2, ft)];
        us.forEach(function (hh, row) {
          addB('upanel_' + hh, 4);
          addB('fixbolt', 4 * C.UNIV_BOLTS[hh]); addB('superplate', 4 * C.UNIV_BOLTS[hh]);
          if (row > 0) addB('clamp', 8);
          rc.rows.push(hh); panelCount += 4;
        });
      }
      var formH = rc.rows.reduce(function (s1, v) { return s1 + v; }, 0);
      if (c.chamfer) addB('triledge', 4 * Math.ceil(formH / 108));
      colArea += 2 * (a + b) * h;
      // plumbing: low columns / pedestals (A024), taller columns 2 struts per A005 (A020 29C)
      if (formH <= 108) {
        if (Math.min(a, b) >= 24 && h <= 48) rc.bracing = 'None needed (A024 note 2)';
        else {
          var ps = formH <= 36 || h <= 48 ? 'adjstrut120' : 'strut260';
          addB(ps, 2); addB('strutheadeb', 2); addB('strutshoeeb', 2); addB('bracingclip', 4); addB('anchor', 6); addB('coil', 6);
          rc.bracing = '2 × ' + C.ARTICLES[ps].name + ' + 4 bracing clips (A024)';
        }
      } else {
        var cb = C.bracing(formH, wind);
        if (cb) {
          cb.parts.forEach(function (p) { addB(p, 2); });
          var an = 2 * cb.anchors;
          if (cb.pipe) { cb.pipe.parts.forEach(function (p) { addB(p, 2); }); an += 2 * cb.pipe.anchors; }
          addB('anchor', an); addB('coil', an);
          rc.bracing = '2 × ' + cb.label + (cb.pipe ? ' + 2 × ' + cb.pipe.label : '') + ' (A020 29C)';
        }
      }
    });
    totalArea += colArea;

    // --- stats ---
    var weight = 0;
    Object.keys(bom).forEach(function (k) { weight += bom[k] * C.ARTICLES[k].lbs; });
    out.stats = { walls: W.length, wallLength: totalLen, formArea: totalArea / 144, panels: panelCount, corners: out.corners.length, tees: out.tees.length, columns: out.columns.length, weight: weight, maxPanelWidth: maxW };
    return out;
  }

  function bomRows(bom) {
    var order = ['panel_', 'ic_', 'bc_', 'oc_', 'hi_', 'ha_', 'fb_', 'lb_', 'wedge', 'clamp', 'adjclamp', 'clip', 'waling', 'fxwaling', 'ws10', 'fixbolt', 'stopend', 'pil_', 'upanel_', 'triledge', 'seal', 'tt', 'superplate', 'adjstrut', 'strut', 'strutheadeb', 'strutshoeeb', 'propshoe', 'pipe', 'speed', 'bracinghead', 'bracingclip', 'anchor', 'coil', 'bracket60', 'handrailclamp', 'wk_', 'liftinghook', 'chain4'];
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

  // Group walls that touch (shared ends, T-walls) into structures. A group with two or more corners
  // is a core (C-shape, box, ...); a long run is foundation walls; a straight or L-shaped group is a shearwall. w.cat ('core'/'shear'/'foundation')
  // on any wall of the group overrides that.
  function groupWalls(walls) {
    var W = walls.filter(function (w) { return Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1; });
    var par = W.map(function (_, i) { return i; });
    var find = function (i) { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
    var join = function (i, j) { par[find(i)] = find(j); };
    var corners = W.map(function () { return 0; });
    var pts = [];
    W.forEach(function (w, i) { pts.push({ p: { x: w.x1, y: w.y1 }, i: i, d: { x: w.x2 - w.x1, y: w.y2 - w.y1 } }, { p: { x: w.x2, y: w.y2 }, i: i, d: { x: w.x1 - w.x2, y: w.y1 - w.y2 } }); });
    pts.forEach(function (a, ia) {
      pts.forEach(function (b, ib) {
        if (ib <= ia || a.i === b.i || !near(a.p, b.p)) return;
        join(a.i, b.i);
        var c = dot(a.d, b.d) / (len(a.d) * len(b.d));
        if (c > -0.9998) corners[a.i]++;
      });
      // T-wall: this end on the face of another wall
      W.forEach(function (o, j) {
        if (j === a.i) return;
        var L = Math.hypot(o.x2 - o.x1, o.y2 - o.y1), ux = (o.x2 - o.x1) / L, uy = (o.y2 - o.y1) / L;
        var vx = a.p.x - o.x1, vy = a.p.y - o.y1, sv = vx * ux + vy * uy, dd = Math.abs(ux * vy - uy * vx);
        if (sv > EPS && sv < L - EPS && dd <= o.t / 2 + EPS) { join(a.i, j); corners[a.i]++; }
      });
    });
    var map = {}, groups = [];
    W.forEach(function (w, i) {
      var r = find(i);
      if (!map[r]) { map[r] = { ids: [], walls: [], corners: 0, cat: null }; groups.push(map[r]); }
      map[r].ids.push(w.id); map[r].walls.push(w); map[r].corners += corners[i];
      if (!map[r].cat && (w.cat === 'core' || w.cat === 'shear' || w.cat === 'foundation')) map[r].cat = w.cat;
    });
    var nc = 0, ns = 0, nf = 0;
    groups.forEach(function (g) {
      // a long run of wall (perimeter / foundation walls: over 160' in all, or over 50' across) is not a
      // core: it is formed inside and outside as drawn, never closed as a box, no bias-cut corners
      var total = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      g.walls.forEach(function (w) {
        total += Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        x0 = Math.min(x0, w.x1, w.x2); x1 = Math.max(x1, w.x1, w.x2); y0 = Math.min(y0, w.y1, w.y2); y1 = Math.max(y1, w.y1, w.y2);
      });
      g.length = total;
      g.auto = g.corners >= 1 && (total > 160 * 12 || Math.max(x1 - x0, y1 - y0) > 50 * 12) ? 'foundation' : g.corners >= 2 ? 'core' : 'shear';
      g.kind = g.cat || g.auto;
      g.name = g.kind === 'core' ? 'Core ' + (++nc) : g.kind === 'foundation' ? 'Foundation walls ' + (++nf) : 'Shearwall ' + (++ns);
    });
    return groups;
  }

  root.FramiEngine = { compute: compute, groupWalls: groupWalls, chooseStack: chooseStack, bandRun: bandRun, fillRun: fillRun, bomRows: bomRows };
})(typeof window !== 'undefined' ? window : globalThis);
