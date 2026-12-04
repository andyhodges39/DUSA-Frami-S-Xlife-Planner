/* Wall detection from plan line work.
 * Input: straight segments in world inches [{x1,y1,x2,y2}] (y up).
 * Output: wall centerlines [{x1,y1,x2,y2,t}] found as pairs of parallel lines
 * a wall thickness apart (the same idea as the Trägerschalung planner's PDF import).
 */
(function (root) {
  'use strict';

  function detectWalls(segs, opts) {
    opts = opts || {};
    var tMin = opts.tMin || 6, tMax = opts.tMax || 30;
    var minLen = opts.minLen || 24;       // shortest wall kept (in)
    var minSeg = opts.minSeg || 6;        // ignore shorter line pieces (in)
    var angTol = 0.5;                     // degrees

    // 1. normalise each segment: direction angle in [0,180), offset, interval
    var groups = {};
    segs.forEach(function (s) {
      var dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy);
      if (L < minSeg) return;
      var ang = Math.atan2(dy, dx) * 180 / Math.PI;
      if (ang < 0) ang += 180;
      if (ang >= 180 - angTol / 2) ang -= 180;
      var key = Math.round(ang / angTol);
      var g = groups[key];
      if (!g) {
        var a = key * angTol * Math.PI / 180;
        g = groups[key] = { key: key, u: { x: Math.cos(a), y: Math.sin(a) }, lines: [] };
      }
      var u = g.u, n = { x: -u.y, y: u.x };
      var s0 = s.x1 * u.x + s.y1 * u.y, s1 = s.x2 * u.x + s.y2 * u.y;
      var o = ((s.x1 + s.x2) / 2) * n.x + ((s.y1 + s.y2) / 2) * n.y;
      g.lines.push({ o: o, s0: Math.min(s0, s1), s1: Math.max(s0, s1) });
    });

    var walls = [];
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      // 2. merge collinear overlapping pieces
      var ls = g.lines.sort(function (a, b) { return a.o - b.o || a.s0 - b.s0; });
      var clusters = [];
      ls.forEach(function (l) {
        var c = clusters[clusters.length - 1];
        if (c && Math.abs(l.o - c.o) <= 0.15) { c.items.push(l); } else clusters.push({ o: l.o, items: [l] });
      });
      var merged = [];
      clusters.forEach(function (c) {
        c.items.sort(function (a, b) { return a.s0 - b.s0; });
        var cur = null;
        c.items.forEach(function (l) {
          if (cur && l.s0 <= cur.s1 + 0.5) cur.s1 = Math.max(cur.s1, l.s1);
          else { cur = { o: c.o, s0: l.s0, s1: l.s1, used: [] }; merged.push(cur); }
        });
      });
      merged.sort(function (a, b) { return a.o - b.o; });

      // 3. candidate pairs of parallel lines a wall thickness apart
      var cands = [];
      for (var i = 0; i < merged.length; i++) {
        for (var j = i + 1; j < merged.length; j++) {
          var d = merged[j].o - merged[i].o;
          if (d < tMin - 0.01) continue;
          if (d > tMax + 0.01) break;
          var a0 = Math.max(merged[i].s0, merged[j].s0), a1 = Math.min(merged[i].s1, merged[j].s1);
          if (a1 - a0 < minLen) continue;
          cands.push({ i: merged[i], j: merged[j], d: d, s0: a0, s1: a1 });
        }
      }
      // 4. nearest partners first; a stretch of line belongs to one wall only
      cands.sort(function (a, b) { return a.d - b.d; });
      var u = g.u, n = { x: -u.y, y: u.x };
      cands.forEach(function (c) {
        var span = c.s1 - c.s0;
        // a line lying between the pair over most of the span means this is not one wall
        var between = merged.some(function (m) {
          return m !== c.i && m !== c.j && m.o > c.i.o + 0.15 && m.o < c.j.o - 0.15 &&
            Math.min(m.s1, c.s1) - Math.max(m.s0, c.s0) > span * 0.5;
        });
        if (between && !opts.noBetween) return;
        // keep only the stretches not already taken by a nearer partner
        var free = [[c.s0, c.s1]];
        c.i.used.concat(c.j.used).forEach(function (u) {
          var nf = [];
          free.forEach(function (f) {
            if (u[1] <= f[0] || u[0] >= f[1]) { nf.push(f); return; }
            if (u[0] > f[0]) nf.push([f[0], u[0]]);
            if (u[1] < f[1]) nf.push([u[1], f[1]]);
          });
          free = nf;
        });
        var o = (c.i.o + c.j.o) / 2;
        free.forEach(function (f) {
          if (f[1] - f[0] < minLen) return;
          if (opts.accept && !opts.accept(u, n, c.i.o, c.j.o, f[0], f[1])) return;
          c.i.used.push(f); c.j.used.push(f);
          walls.push({ u: u, n: n, o: o, s0: f[0], s1: f[1], t: Math.round(c.d * 4) / 4, key: g.key });
        });
      });
    });

    // 5. join collinear pieces of the same wall (split by junctions or small openings)
    // (pieces sorted along the line; offsets may differ by a hair, so match any joined piece, not just the last)
    walls.sort(function (a, b) { return a.key - b.key || a.s0 - b.s0; });
    var joined = [];
    walls.forEach(function (w) {
      var p = joined.filter(function (q) {
        return q.key === w.key && Math.abs(q.o - w.o) < 0.5 && Math.abs(q.t - w.t) < 0.5 && w.s0 - q.s1 <= tMax && q.s0 - w.s1 <= tMax;
      })[0];
      if (p) { p.s0 = Math.min(p.s0, w.s0); p.s1 = Math.max(p.s1, w.s1); } else joined.push(w);
    });

    var out = joined.map(function (w) {
      return {
        a: { x: w.u.x * w.s0 + w.n.x * w.o, y: w.u.y * w.s0 + w.n.y * w.o },
        b: { x: w.u.x * w.s1 + w.n.x * w.o, y: w.u.y * w.s1 + w.n.y * w.o },
        u: w.u, t: w.t
      };
    });

    // 6. extend wall ends to meet crossing walls (corners and junctions)
    function lineInter(p, d, q, e) {
      var den = d.x * e.y - d.y * e.x;
      if (Math.abs(den) < 1e-6) return null;
      var t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
      return { x: p.x + d.x * t, y: p.y + d.y * t };
    }
    out.forEach(function (w) {
      ['a', 'b'].forEach(function (end) {
        var P = w[end], best = null, bd = Infinity;
        out.forEach(function (o) {
          if (o === w) return;
          if (Math.abs(w.u.x * o.u.y - w.u.y * o.u.x) < 0.2) return; // near parallel
          var X = lineInter(P, w.u, o.a, o.u);
          if (!X) return;
          var dist = Math.hypot(X.x - P.x, X.y - P.y);
          if (dist > o.t / 2 + w.t / 2 + 1) return;
          // X must lie on the other wall (or within its thickness of its ends)
          var oL = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y);
          var s = (X.x - o.a.x) * o.u.x + (X.y - o.a.y) * o.u.y;
          if (s < -w.t / 2 - 1 || s > oL + w.t / 2 + 1) return;
          // only extend outward (away from the wall's own body) or trim slightly
          if (dist < bd) { bd = dist; best = X; }
        });
        if (best) w[end] = best;
      });
    });
    // ends of both walls at an L corner now sit on the corner point; snap near-identical points
    var pts = [];
    out.forEach(function (w) { ['a', 'b'].forEach(function (e) {
      var p = w[e], hit = pts.filter(function (q) { return Math.hypot(q.x - p.x, q.y - p.y) < 0.75; })[0];
      if (hit) w[e] = { x: hit.x, y: hit.y }; else pts.push(p);
    }); });

    function r16(v) { return Math.round(v * 16) / 16; }
    return out.filter(function (w) { return Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) >= minLen; })
      .map(function (w) { return { x1: r16(w.a.x), y1: r16(w.a.y), x2: r16(w.b.x), y2: r16(w.b.y), t: w.t }; });
  }

  // Walls from filled areas (concrete poché): polys = [{eo, rings: [[{x,y}...]...]}] in world inches.
  // Pairs of parallel fill edges a wall thickness apart count only where the strip between them is filled
  // and the far side of each edge is not, so lines elsewhere on the drawing are ignored.
  function detectFilledWalls(polys, opts) {
    opts = opts || {};
    var segs = [];
    polys.forEach(function (pl) {
      var xs = [], ys = [];
      pl.rings.forEach(function (r) {
        r.forEach(function (p) { xs.push(p.x); ys.push(p.y); });
        for (var i = 0; i < r.length; i++) {
          var a = r[i], b = r[(i + 1) % r.length];
          if (Math.hypot(b.x - a.x, b.y - a.y) > 0.05) segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
      });
      pl.box = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
    });
    function inPoly(pl, x, y) {
      var b = pl.box;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
      var wind = 0, cross = 0;
      pl.rings.forEach(function (r) {
        for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
          var a = r[j], c = r[i];
          if ((a.y > y) !== (c.y > y)) {
            var xi = a.x + (y - a.y) * (c.x - a.x) / (c.y - a.y);
            if (xi > x) { cross++; wind += c.y > a.y ? 1 : -1; }
          }
        }
      });
      return pl.eo ? (cross % 2 === 1) : wind !== 0;
    }
    function filled(x, y) { for (var i = 0; i < polys.length; i++) if (inPoly(polys[i], x, y)) return true; return false; }
    var accept = function (u, n, oi, oj, s0, s1) {
      var k = Math.max(4, Math.min(40, Math.floor((s1 - s0) / 12))), inMid = 0, outI = 0, outJ = 0, om = (oi + oj) / 2;
      for (var q = 0; q < k; q++) {
        var sv = s0 + (s1 - s0) * (q + 0.5) / k;
        var P = function (o) { return { x: u.x * sv + n.x * o, y: u.y * sv + n.y * o }; };
        var m = P(om), a = P(oi - 1.5), b = P(oj + 1.5);
        if (filled(m.x, m.y)) inMid++;
        if (filled(a.x, a.y)) outI++;
        if (filled(b.x, b.y)) outJ++;
      }
      return inMid >= 0.85 * k && outI <= 0.35 * k && outJ <= 0.35 * k;
    };
    return detectWalls(segs, { tMin: opts.tMin, tMax: opts.tMax, minLen: opts.minLen || 12, noBetween: true, accept: accept });
  }

  // Isolated columns: a grey-filled ring that is a rectangle (straight edges, fills >= 88% of its own
  // oriented box), 8" to cMax on a side and no longer than 2.5 x its width. Curved rings (circles of
  // pile caps / piers) are skipped. Returns [{x, y, a, b, rot}] in world inches, a along the ring's long edge direction.
  function detectFilledColumns(polys, opts) {
    opts = opts || {};
    var cMin = opts.cMin || 8, cMax = opts.cMax || 60, out = [];
    function clean(r) {
      var pts = [];
      r.forEach(function (p) { var l = pts[pts.length - 1]; if (!l || Math.hypot(p.x - l.x, p.y - l.y) > 0.05) pts.push(p); });
      if (pts.length > 3 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 0.05) pts.pop();
      // drop points that lie on a straight edge (CAD polylines often carry extra vertices)
      for (var pass = 0; pass < 2 && pts.length > 3; pass++) {
        pts = pts.filter(function (p, i) {
          var a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
          var cr = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x), L = Math.hypot(b.x - a.x, b.y - a.y);
          return !(L > 0 && Math.abs(cr) / L < 0.25);
        });
      }
      return pts;
    }
    function areaOf(pts) {
      var area = 0;
      for (var i = 0; i < pts.length; i++) { var a = pts[i], b = pts[(i + 1) % pts.length]; area += a.x * b.y - b.x * a.y; }
      return Math.abs(area) / 2;
    }
    // a column when pts (a ring, or the hull of several) is a rectangle that the filled area covers
    function tryRect(pts, area, maxCover) {
      if (pts.length < 4 || pts.length > 12) return false;
      var best = null, i;
      // orientation from the longest edge
      for (i = 0; i < pts.length; i++) {
        var p = pts[i], q = pts[(i + 1) % pts.length], L = Math.hypot(q.x - p.x, q.y - p.y);
        if (!best || L > best.L) best = { L: L, ux: (q.x - p.x) / L, uy: (q.y - p.y) / L };
      }
      var u = { x: best.ux, y: best.uy }, n = { x: -u.y, y: u.x }, s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9;
      pts.forEach(function (p) {
        var s = p.x * u.x + p.y * u.y, t = p.x * n.x + p.y * n.y;
        s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
      });
      var w = s1 - s0, h = t1 - t0;
      if (!(w > 0 && h > 0) || area < 0.88 * w * h || area > maxCover * w * h) return false;
      if (Math.min(w, h) < cMin || Math.max(w, h) > cMax || Math.max(w, h) > 3 * Math.min(w, h)) return false;
      var sm = (s0 + s1) / 2, tm = (t0 + t1) / 2;
      var cx = u.x * sm + n.x * tm, cy = u.y * sm + n.y * tm;
      var rot = Math.atan2(u.y, u.x) * 180 / Math.PI;
      rot = ((rot % 180) + 180) % 180;
      // snap to the axes: a = size along x, b = size along y
      var a2 = w, b2 = h;
      if (Math.abs(rot - 90) < 45) { a2 = h; b2 = w; rot -= 90; } else if (rot > 135) rot -= 180;
      var c = { x: cx, y: cy, a: Math.round(a2 * 2) / 2, b: Math.round(b2 * 2) / 2, rot: Math.round(rot * 10) / 10 };
      if (!out.some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) < 2 && Math.abs(o.a - c.a) < 2 && Math.abs(o.b - c.b) < 2; })) out.push(c);
      return true;
    }
    function hull(P) {
      P = P.slice().sort(function (a, b) { return a.x - b.x || a.y - b.y; });
      var cr = function (o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); };
      var lo = [], up = [];
      P.forEach(function (p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-9) lo.pop(); lo.push(p); });
      P.slice().reverse().forEach(function (p) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 1e-9) up.pop(); up.push(p); });
      return lo.slice(0, -1).concat(up.slice(0, -1));
    }
    // 1) single rings that are rectangles
    var rest = [];
    polys.forEach(function (pl) {
      pl.rings.forEach(function (r) {
        if (r.curved) return;
        var pts = clean(r);
        if (pts.length < 3) return;
        if (!tryRect(pts, areaOf(pts), 1.02)) rest.push(pts);
      });
    });
    // 2) columns drawn as several pieces (CAD exports often fill a rectangle as two or more triangles,
    //    sometimes twice over): pieces that touch are grouped, duplicates dropped, and the group is a
    //    column when its outline is a rectangle that the pieces fill
    var seen = {}, pcs = [];
    rest.forEach(function (pts) {
      var key = pts.map(function (p) { return Math.round(p.x * 4) + ',' + Math.round(p.y * 4); }).sort().join(';');
      if (seen[key]) return; seen[key] = 1;
      var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
      var bx = [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
      if (bx[2] - bx[0] > cMax * 1.5 || bx[3] - bx[1] > cMax * 1.5) return;
      pcs.push({ pts: pts, box: bx, area: areaOf(pts) });
    });
    var par = pcs.map(function (_, i) { return i; });
    var find = function (i) { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    var idx = pcs.map(function (_, i) { return i; }).sort(function (i, j) { return pcs[i].box[0] - pcs[j].box[0]; });
    for (var ii = 0; ii < idx.length; ii++) {
      var A = pcs[idx[ii]];
      for (var jj = ii + 1; jj < idx.length; jj++) {
        var B = pcs[idx[jj]];
        if (B.box[0] > A.box[2] + 0.25) break;
        if (B.box[1] <= A.box[3] + 0.25 && B.box[3] >= A.box[1] - 0.25) par[find(idx[ii])] = find(idx[jj]);
      }
    }
    var groups = {};
    pcs.forEach(function (pc, i) { var r = find(i); (groups[r] = groups[r] || []).push(pc); });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      if (g.length < 2 || g.length > 16) return;
      var all = [], area = 0;
      g.forEach(function (pc) { all = all.concat(pc.pts); area += pc.area; });
      tryRect(clean(hull(all)), area, 1.02);
    });
    return out;
  }

  root.FramiDetect = { detectWalls: detectWalls, detectFilledWalls: detectFilledWalls, detectFilledColumns: detectFilledColumns };
})(typeof window !== 'undefined' ? window : globalThis);
