/*
 * Profile matching: find moulding patterns that share the same shape.
 * ------------------------------------------------------------
 * Pure math, no DOM (runs in the browser and in Node for tests).
 *
 * How it works
 *  1. A profile comes in as a closed outline: [[x, y], …] in inches, y up,
 *     back of the board at the bottom.
 *  2. The outline is stretched to a unit square. Any pattern can be run
 *     thicker, thinner, wider or narrower, so proportions are compared
 *     separately (aspect) and never hide a match.
 *  3. Fingerprint = four functions sampled across the shape:
 *       top    face height at 96 points across the width (the visible profile)
 *       bottom back height at 96 points (relief kerfs, back bands)
 *       left / right  edge depth at 32 points up the thickness (tongue, groove, rabbet)
 *  4. Distance = weighted RMS difference of the fingerprints, taken as the
 *     smaller of "as drawn" and "mirrored" (a reversed profile is the same knife).
 *  5. Similarity % = 100 × (1 − distance / 0.2), clamped to 0–100.
 *     Same profile ≥ 86, very similar ≥ 75, related ≥ 60 (see TIERS).
 *
 * 2,300 patterns → ~2.6 million pairs. Mirrors are cached and a pair stops
 * as soon as its face alone rules out a match, so the full check runs in
 * about a second in a browser.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ProfileMatch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const NX = 96, NY = 32;
  const W = { top: 0.55, bottom: 0.15, left: 0.15, right: 0.15 };
  const TIERS = [
    // Tuned on the shop's own traced profiles: two different standard base
    // caps (WM-163 / WM-164) score 74; the same profile traced twice by hand
    // scores 88-96. "Same" sits in that gap. Re-check once more real
    // profiles are traced.
    { min: 86, key: "same", label: "Same profile" },
    { min: 75, key: "very", label: "Very similar" },
    { min: 60, key: "related", label: "Related" },
  ];

  function bbox(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }

  // All crossings of the closed polygon with the vertical line X = x (or horizontal Y = y).
  function crossings(pts, v, axis) {
    const a = axis, b = 1 - axis, out = [];
    for (let i = 0, n = pts.length; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      if ((p[a] <= v) !== (q[a] <= v)) out.push(p[b] + (v - p[a]) / (q[a] - p[a]) * (q[b] - p[b]));
    }
    return out;
  }

  /**
   * Straight runs of an outline: stretches where every point stays within
   * `tol` of the line joining the run's ends. Measured this way a traced
   * staircase of pixels along a straight back still counts as one edge.
   */
  function straightRuns(pts, tol) {
    const n = pts.length, runs = [];
    let i = 0;
    while (i < n) {
      let j = i + 1;
      // Grow the run while all points between stay close to the chord.
      for (; j - i < n; j++) {
        const A = pts[i], B = pts[(j + 1) % n];
        const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1e-12;
        let ok = true;
        for (let k = i + 1; k <= j; k++) {
          const P = pts[k % n];
          if (Math.abs((B[0] - A[0]) * (A[1] - P[1]) - (A[0] - P[0]) * (B[1] - A[1])) / L > tol) { ok = false; break; }
        }
        if (!ok) break;
      }
      const A = pts[i], B = pts[j % n];
      runs.push({ a: i, b: j % n, len: Math.hypot(B[0] - A[0], B[1] - A[1]), ang: fitAngle(pts, i, j, Math.atan2(B[1] - A[1], B[0] - A[0])) });
      i = j;
    }
    return runs;
  }

  // Direction of the best-fit line through points i..j (least squares), so a
  // long back's angle comes from all of it rather than its two rounded ends.
  // Keeps the end-to-end direction so the run still points the same way.
  function fitAngle(pts, i, j, chordAng) {
    const n = pts.length, m = j - i + 1;
    if (m < 4) return chordAng;
    let sx = 0, sy = 0;
    for (let k = i; k <= j; k++) { sx += pts[k % n][0]; sy += pts[k % n][1]; }
    const mx = sx / m, my = sy / m;
    let sxx = 0, syy = 0, sxy = 0;
    for (let k = i; k <= j; k++) { const dx = pts[k % n][0] - mx, dy = pts[k % n][1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    let a = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    if (Math.cos(a - chordAng) < 0) a += Math.PI;
    return a;
  }

  // Rotate so the given run is horizontal at the bottom, profile above it.
  function layOn(pts, run) {
    const c = Math.cos(-run.ang), sn = Math.sin(-run.ang);
    let out = pts.map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
    const bb = bbox(out), backY = out[run.a][1];
    if (backY - bb.y0 > bb.y1 - backY) out = out.map(([x, y]) => [x, -y]);
    return out;
  }

  const tolFor = (pts) => { const bb = bbox(pts); return Math.hypot(bb.w, bb.h) * 0.004; };

  /**
   * Lay a moulding profile on its back: the longest straight run of the
   * outline (the flat back that rides the moulder bed) goes horizontal at the
   * bottom. Works the same whether a drawing shows the piece flat, standing
   * up, or sprung like installed crown.
   */
  function orient(pts) {
    const runs = straightRuns(pts, tolFor(pts));
    return layOn(pts, runs.reduce((m, r) => (r.len > m.len ? r : m), runs[0]));
  }

  /**
   * Lay a knife on its back. A knife's back isn't always its longest edge (a
   * narrow knife is taller than it is wide), so the shape of the blank is
   * used instead: a side edge has the other straight side running parallel
   * to it across the knife, but the back has the profiled cutting edge
   * across from it. The back is the long straight edge with the least
   * straight, parallel edge facing it.
   */
  function orientKnife(pts) {
    const runs = straightRuns(pts, tolFor(pts));
    const longest = Math.max(...runs.map((r) => r.len));
    const cands = runs.filter((r) => r.len >= longest * 0.3);
    let best = null;
    for (const r of cands) {
      let facing = 0;
      for (const q of runs) {
        if (q === r) continue;
        const d = Math.abs(Math.atan2(Math.sin(q.ang - r.ang - Math.PI), Math.cos(q.ang - r.ang - Math.PI)));
        if (d < 0.1) facing += q.len;            // within ~6 degrees of parallel, running the other way
      }
      const score = r.len * (1 - Math.min(1, facing / r.len));
      if (!best || score > best.score) best = { score, r };
    }
    return layOn(pts, best.r);
  }

  /**
   * Fingerprint of a closed outline. Returns null for a degenerate shape.
   * Pass { orient: false } if the outline is already back-down.
   */
  function fingerprint(pts, opts = {}) {
    if (!pts || pts.length < 3) return null;
    if (opts.orient !== false) pts = orient(pts);
    const bb = bbox(pts);
    if (!(bb.w > 0 && bb.h > 0)) return null;
    const P = pts.map(([x, y]) => [(x - bb.x0) / bb.w, (y - bb.y0) / bb.h]);
    const top = new Float64Array(NX), bottom = new Float64Array(NX);
    const left = new Float64Array(NY), right = new Float64Array(NY);
    for (let i = 0; i < NX; i++) {
      const c = crossings(P, (i + 0.5) / NX, 0);
      top[i] = c.length ? Math.max(...c) : 0;
      bottom[i] = c.length ? Math.min(...c) : 0;
    }
    for (let j = 0; j < NY; j++) {
      const c = crossings(P, (j + 0.5) / NY, 1);
      left[j] = c.length ? Math.min(...c) : 0;
      right[j] = c.length ? 1 - Math.max(...c) : 0;   // stored as depth in from the right edge
    }
    return { top, bottom, left, right, aspect: bb.w / bb.h };
  }

  // Mirror left↔right: face and back reverse; the edges swap. Cached on the
  // fingerprint so the all-pairs check doesn't rebuild it 2,300 times over.
  function mirror(f) {
    if (!f._m) f._m = { top: f.top.slice().reverse(), bottom: f.bottom.slice().reverse(), left: f.right, right: f.left, aspect: f.aspect };
    return f._m;
  }

  function rms(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s / a.length); }
  // Weighted distance; gives up early (returns Infinity) once the face alone
  // is already past `limit`, which skips most pairs in a big catalog.
  function distance(a, b, limit = Infinity) {
    const top = W.top * rms(a.top, b.top);
    if (top > limit) return Infinity;
    return top + W.bottom * rms(a.bottom, b.bottom) + W.left * rms(a.left, b.left) + W.right * rms(a.right, b.right);
  }
  const SCALE = 0.2;
  const toSim = (d) => Math.max(0, Math.min(100, 100 * (1 - d / SCALE)));

  /**
   * Compare two fingerprints → { similarity 0–100, mirrored, tier, aspectRatio }.
   * minSimilarity (optional) lets it bail out early on a clear non-match;
   * the similarity returned for those is 0.
   */
  function compare(a, b, minSimilarity = 0) {
    const limit = minSimilarity > 0 ? SCALE * (1 - minSimilarity / 100) : Infinity;
    const d1 = distance(a, b, limit), d2 = distance(a, mirror(b), limit);
    const d = Math.min(d1, d2);
    const similarity = Number.isFinite(d) ? toSim(d) : 0;
    return { similarity, mirrored: d2 < d1 - 1e-9, tier: tierFor(similarity), aspectRatio: a.aspect / b.aspect };
  }

  // ---- Knife edges ----------------------------------------------------------
  //
  // A moulder knife's cutting edge is the moulding face turned upside down:
  // where the knife reaches farthest, the moulding is lowest. The knife's body
  // height changes every time it's reground, so only the edge is compared:
  // its height across the width, scaled to its own depth (0 = shallowest
  // point, 1 = deepest). Knife-to-knife compares edges as they are;
  // knife-to-catalog turns the knife edge over first (invert).

  /** Edge fingerprint of an outline (knife, or a moulding's face). */
  function edgeFingerprint(pts, { orient: doOrient = true, knife = false, invert = false } = {}) {
    if (!pts || pts.length < 3) return null;
    if (knife) pts = orientKnife(pts);
    else if (doOrient) pts = orient(pts);
    const bb = bbox(pts);
    if (!(bb.w > 0 && bb.h > 0)) return null;
    // Sample from 2% to 98% across: right at the ends a knife's sides lean a
    // hair and carry side clearance, which says nothing about the pattern.
    const e = new Float64Array(NX), M0 = 0.02;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < NX; i++) {
      const c = crossings(pts, bb.x0 + (M0 + ((i + 0.5) / NX) * (1 - 2 * M0)) * bb.w, 0);
      e[i] = c.length ? Math.max(...c) : bb.y0;
      lo = Math.min(lo, e[i]); hi = Math.max(hi, e[i]);
    }
    const depth = hi - lo;
    if (!(depth > bb.h * 1e-3)) return null;
    // Scale by the edge's own average and spread (not its single highest and
    // lowest points), so one stray point on a shallow edge can't rescale the
    // whole thing.
    let mean = 0; for (let i = 0; i < NX; i++) mean += e[i]; mean /= NX;
    let sd = 0; for (let i = 0; i < NX; i++) sd += (e[i] - mean) ** 2; sd = Math.sqrt(sd / NX);
    for (let i = 0; i < NX; i++) e[i] = (invert ? mean - e[i] : e[i] - mean) / sd;
    // Up to 1 degree of tilt across the width, in these units (see compareEdge).
    const tilt = (bb.w * Math.tan(Math.PI / 180)) / sd;
    return { edge: e, width: bb.w, depth, height: bb.h, tilt };
  }

  // Tuned like TIERS: an edge traced twice to ±1/64" scores 86+, ±1/32" ~75+,
  // and the WM-163 / WM-164 base-cap edges ~67 (related, not the same).
  // Tuned on the shop's profiles and on simulated scans. Distances are in
  // units of the edge's own spread. A ±1/64" re-trace comes out at 0.04-0.13
  // (the shallow WM-4048 crown is the 0.13: 1/64" is a tenth of its relief);
  // the closest two different patterns, WM-163 / WM-164, at 0.18. So a
  // re-trace scores 86+ (same) and those two ~80 (very similar: shown, not
  // merged).
  const EDGE_SCALE = 0.92;
  const TX = Array.from({ length: NX }, (_, i) => (i + 0.5) / NX - 0.5);
  const TT = TX.reduce((s, t) => s + t * t, 0);

  // RMS difference after taking out up to `maxTilt` of straight-line slope:
  // a profile drawn or scanned a fraction of a degree off square is the same.
  function edgeDist(a, b, maxTilt) {
    let sd = 0;
    for (let i = 0; i < NX; i++) sd += (a[i] - b[i]) * TX[i];
    const k = Math.max(-maxTilt, Math.min(maxTilt, sd / TT));
    let s = 0;
    for (let i = 0; i < NX; i++) { const d = a[i] - b[i] - k * TX[i]; s += d * d; }
    return Math.sqrt(s / NX);
  }

  /** Compare two edge fingerprints → { similarity, mirrored, tier, widthRatio }. */
  function compareEdge(a, b, minSimilarity = 0) {
    if (!b._r) b._r = b.edge.slice().reverse();
    const tilt = Math.min(a.tilt || 0, b.tilt || 0);
    const d1 = edgeDist(a.edge, b.edge, tilt), d2 = edgeDist(a.edge, b._r, tilt), d = Math.min(d1, d2);
    let similarity = Math.max(0, Math.min(100, 100 * (1 - d / EDGE_SCALE)));
    if (similarity < minSimilarity) similarity = 0;
    return { similarity, mirrored: d2 < d1 - 1e-9, tier: tierFor(similarity), widthRatio: a.width / b.width };
  }

  /** Best edge matches among items [{ id, ef }]. */
  function rankEdges(ef, items, { limit = 10, minSimilarity = 60 } = {}) {
    const out = [];
    for (const it of items) {
      if (!it.ef) continue;
      const c = compareEdge(ef, it.ef, minSimilarity);
      if (c.similarity >= minSimilarity) out.push({ id: it.id, ...c });
    }
    return out.sort((x, y) => y.similarity - x.similarity).slice(0, limit);
  }

  function tierFor(s) { return TIERS.find((t) => s >= t.min) || null; }

  /** Best matches for one fingerprint among items [{ id, fp }]. */
  function rank(fp, items, { limit = 10, minSimilarity = 60, excludeId } = {}) {
    const out = [];
    for (const it of items) {
      if (!it.fp || it.id === excludeId) continue;
      const c = compare(fp, it.fp, minSimilarity);
      if (c.similarity >= minSimilarity) out.push({ id: it.id, ...c });
    }
    return out.sort((x, y) => y.similarity - x.similarity).slice(0, limit);
  }

  /**
   * Every pair at or above minSimilarity, plus groups (connected sets) of
   * patterns that are the "same profile" as each other.
   */
  function findDuplicates(items, { minSimilarity = 75, groupAt = 86 } = {}) {
    const list = items.filter((i) => i.fp);
    const pairs = [];
    const parent = list.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const c = compare(list[i].fp, list[j].fp, minSimilarity);
        if (c.similarity >= minSimilarity) {
          pairs.push({ a: list[i].id, b: list[j].id, ...c });
          if (c.similarity >= groupAt) parent[find(i)] = find(j);
        }
      }
    }
    const groups = {};
    list.forEach((it, i) => { (groups[find(i)] = groups[find(i)] || []).push(it.id); });
    return {
      compared: (list.length * (list.length - 1)) / 2,
      pairs: pairs.sort((x, y) => y.similarity - x.similarity),
      groups: Object.values(groups).filter((g) => g.length > 1),
    };
  }

  return { fingerprint, edgeFingerprint, compareEdge, rankEdges, orient, orientKnife, compare, rank, findDuplicates, mirror, tierFor, TIERS };
});
