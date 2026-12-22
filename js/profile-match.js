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
 *
 * 2,300 patterns → ~2.6 million pairs, each about 260 multiplications:
 * under a second on any laptop.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ProfileMatch = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const NX = 96, NY = 32;
  const W = { top: 0.55, bottom: 0.15, left: 0.15, right: 0.15 };
  const TIERS = [
    { min: 92, key: "same", label: "Same profile" },
    { min: 80, key: "very", label: "Very similar" },
    { min: 65, key: "related", label: "Related" },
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

  /** Fingerprint of a closed outline. Returns null for a degenerate shape. */
  function fingerprint(pts) {
    if (!pts || pts.length < 3) return null;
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

  // Mirror left↔right: face and back reverse; the edges swap.
  function mirror(f) {
    return { top: f.top.slice().reverse(), bottom: f.bottom.slice().reverse(), left: f.right, right: f.left, aspect: f.aspect };
  }

  function rms(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s / a.length); }
  function distance(a, b) {
    return W.top * rms(a.top, b.top) + W.bottom * rms(a.bottom, b.bottom) + W.left * rms(a.left, b.left) + W.right * rms(a.right, b.right);
  }

  /** Compare two fingerprints → { similarity 0–100, mirrored, tier, aspectRatio }. */
  function compare(a, b) {
    const d1 = distance(a, b), m = mirror(b), d2 = distance(a, m);
    const d = Math.min(d1, d2);
    const similarity = Math.max(0, Math.min(100, 100 * (1 - d / 0.2)));
    return { similarity, mirrored: d2 < d1 - 1e-9, tier: tierFor(similarity), aspectRatio: a.aspect / b.aspect };
  }

  function tierFor(s) { return TIERS.find((t) => s >= t.min) || null; }

  /** Best matches for one fingerprint among items [{ id, fp }]. */
  function rank(fp, items, { limit = 10, minSimilarity = 65, excludeId } = {}) {
    const out = [];
    for (const it of items) {
      if (!it.fp || it.id === excludeId) continue;
      const c = compare(fp, it.fp);
      if (c.similarity >= minSimilarity) out.push({ id: it.id, ...c });
    }
    return out.sort((x, y) => y.similarity - x.similarity).slice(0, limit);
  }

  /**
   * Every pair at or above minSimilarity, plus groups (connected sets) of
   * patterns that are the "same profile" as each other.
   */
  function findDuplicates(items, { minSimilarity = 80, groupAt = 92 } = {}) {
    const list = items.filter((i) => i.fp);
    const pairs = [];
    const parent = list.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const c = compare(list[i].fp, list[j].fp);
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

  return { fingerprint, compare, rank, findDuplicates, mirror, tierFor, TIERS };
});
