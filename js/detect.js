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
        if (between) return;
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
          c.i.used.push(f); c.j.used.push(f);
          walls.push({ u: u, n: n, o: o, s0: f[0], s1: f[1], t: Math.round(c.d * 4) / 4, key: g.key });
        });
      });
    });

    // 5. join collinear pieces of the same wall (split by junctions or small openings)
    walls.sort(function (a, b) { return a.key - b.key || a.o - b.o || a.s0 - b.s0; });
    var joined = [];
    walls.forEach(function (w) {
      var p = joined[joined.length - 1];
      if (p && p.key === w.key && Math.abs(p.o - w.o) < 0.5 && Math.abs(p.t - w.t) < 0.5 && w.s0 - p.s1 <= tMax) {
        p.s1 = Math.max(p.s1, w.s1);
      } else joined.push(w);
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

  root.FramiDetect = { detectWalls: detectWalls };
})(typeof window !== 'undefined' ? window : globalThis);
