/*
 * Lumber math for Fort White Custom Wood Works.
 * ------------------------------------------------------------
 * Pure functions, no DOM: used by the calculator page and testable in Node
 * (`node tests/lumber-math.test.js`).
 *
 * Every shop allowance lives in DEFAULTS so it can be tuned in one place.
 * These are starting values — to be reviewed against how the shop actually
 * runs (moulder setup, species, grade, drying).
 *
 * Conventions
 *   - All dimensions are inches unless the name says otherwise (…Ft, …LF).
 *   - Rough lumber is sold by the board foot on NOMINAL thickness in quarters
 *     (4/4 = 1", 8/4 = 2"), regardless of the actual sawn thickness.
 *   - 1 BF = 144 in³ = 1" × 12" × 12".
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LumberMath = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULTS = {
    // Rough stock is sold by nominal thickness in quarters (4/4 = 1").
    quarters: [
      { q: 4,  nominal: 1.0 },
      { q: 5,  nominal: 1.25 },
      { q: 6,  nominal: 1.5 },
      { q: 8,  nominal: 2.0 },
      { q: 10, nominal: 2.5 },
      { q: 12, nominal: 3.0 },
      { q: 16, nominal: 4.0 },
    ],

    // Shop rule for cleaning up rough-sawn stock (bows, twist, cup, saw marks).
    // The planer and moulder can take as little as 1/32" from stock that is
    // already flat, but rough lumber gets at least these:
    rough: {
      perFace: 1 / 8,        // in. off EACH face, top and bottom → 4/4 finishes at 3/4"
      perEdge: 1 / 4,        // in. off EACH edge → a 4" rough board finishes at 3-1/2"
    },

    // Furniture / cut-list work
    cutList: {
      lengthAllowance: 2.0,  // in. per piece: end checks, snipe, squaring
      wastePct: 20,          // % on top: defects, grain selection, yield loss
    },

    // Moulder / profiled stock (blank width = finished + both edge allowances)
    moulder: {
      ripKerf: 0.125,        // in. per strip when ripping blanks from wide boards
      wastePct: 15,          // % for defects, end trim, snipe
      setupLF: 10,           // LF consumed per run for setup / test pieces
    },

    // Paneling / siding / flooring
    coverage: {
      wastePct: 10,          // % for cuts at openings, ends, layout
    },
  };

  // ---------- Parsing & formatting ----------

  /** Parse "3/4", "1-1/2", "1 1/2", "1.5", '1 1/2"' → inches (Number) or NaN. */
  function parseDim(v) {
    if (typeof v === "number") return v;
    if (v == null) return NaN;
    let s = String(v).trim().replace(/["”″]|in\.?$/gi, "").trim();
    if (!s) return NaN;
    const mixed = s.match(/^(\d+(?:\.\d+)?)[\s-]+(\d+)\/(\d+)$/);
    if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
    const frac = s.match(/^(\d+)\/(\d+)$/);
    if (frac) return +frac[1] / +frac[2];
    const quarters = s.match(/^(\d+)\/4$/);
    if (quarters) return +quarters[1] / 4;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  /** 1.5625 → "1-9/16" (nearest 1/denom). */
  function toFraction(x, denom = 16) {
    if (!Number.isFinite(x)) return "—";
    const neg = x < 0; x = Math.abs(x);
    let whole = Math.floor(x);
    let num = Math.round((x - whole) * denom);
    if (num === denom) { whole++; num = 0; }
    let d = denom;
    while (num && num % 2 === 0 && d > 1) { num /= 2; d /= 2; }
    const out = num ? (whole ? `${whole}-${num}/${d}` : `${num}/${d}`) : `${whole}`;
    return (neg ? "-" : "") + out;
  }

  const round = (x, p = 2) => Math.round(x * 10 ** p) / 10 ** p;

  // ---------- Core ----------

  /** Board feet of a piece given thickness, width, length all in inches. */
  function boardFeet(t, w, l) { return (t * w * l) / 144; }

  /**
   * Choose the rough stock for a finished thickness.
   * Returns the quarter-table row, or null if thicker than anything in the table.
   * `forceQ` lets the user pick (e.g. use 8/4 for a 1" part to resaw).
   */
  function roughThickness(finishedT, opts = DEFAULTS, forceQ) {
    const table = quarterTable(opts);
    if (forceQ) return table.find((r) => r.q === +forceQ) || null;
    return table.find((r) => finishedT <= r.maxFinished + 1e-9) || null;
  }

  /** Quarter table with the thickest finished size each rough thickness yields:
   *  nominal − (per-face allowance × 2). */
  function quarterTable(opts = DEFAULTS) {
    const off = 2 * opts.rough.perFace;
    return opts.quarters.map((r) => ({ ...r, maxFinished: r.nominal - off }));
  }

  /**
   * Cut list → rough board feet.
   * pieces: [{ qty, t, w, l, label? }] finished dimensions in inches.
   */
  function cutListEstimate(pieces, opts = DEFAULTS) {
    const a = { ...opts.cutList, ...opts.rough, widthAllowance: 2 * opts.rough.perEdge };
    const rows = pieces.map((p) => {
      const qty = Math.max(0, +p.qty || 0);
      const rough = roughThickness(p.t, opts, p.forceQ);
      const rw = p.w + a.widthAllowance;
      const rl = p.l + a.lengthAllowance;
      const finishedBF = boardFeet(p.t, p.w, p.l) * qty;
      const roughBF = rough ? boardFeet(rough.nominal, rw, rl) * qty : NaN;
      return { ...p, qty, rough, roughW: rw, roughL: rl, finishedBF, roughBF };
    });
    const net = rows.reduce((s, r) => s + (r.roughBF || 0), 0);
    const total = net * (1 + a.wastePct / 100);
    const byStock = {};
    rows.forEach((r) => {
      if (!r.rough) return;
      const k = `${r.rough.q}/4`;
      byStock[k] = (byStock[k] || 0) + r.roughBF * (1 + a.wastePct / 100);
    });
    return {
      rows,
      finishedBF: rows.reduce((s, r) => s + r.finishedBF, 0),
      netRoughBF: net,
      totalRoughBF: total,
      byStock,
      allowances: a,
      errors: rows.filter((r) => !r.rough).map((r) => r.label || `${toFraction(r.t)}" thick part`),
    };
  }

  /**
   * Profiled stock (moulding, beadboard, shiplap …) by linear feet.
   * { t, w, linearFeet } finished profile dimensions in inches.
   */
  function linearEstimate({ t, w, linearFeet, forceQ }, opts = DEFAULTS) {
    const a = { ...opts.moulder, ...opts.rough, widthAllowance: 2 * opts.rough.perEdge };
    const rough = roughThickness(t, opts, forceQ);
    const blankW = w + a.widthAllowance;
    const pitch = blankW + a.ripKerf;                 // width of rough board consumed per strip
    const runLF = linearFeet * (1 + a.wastePct / 100) + a.setupLF;
    const bfPerLF = rough ? (rough.nominal * pitch * 12) / 144 : NaN;
    const totalRoughBF = runLF * bfPerLF;
    const finishedBF = (t * w * 12 * linearFeet) / 144;
    return {
      rough, blankW, pitch, runLF, bfPerLF, totalRoughBF, finishedBF,
      yieldPct: finishedBF / totalRoughBF * 100,
      allowances: a,
      // Strips per board for common rough widths — handy for ordering.
      stripsPer: [4, 6, 8, 10, 12].map((bw) => ({ boardW: bw, strips: Math.floor((bw + a.ripKerf) / pitch) })),
    };
  }

  /**
   * Area coverage (paneling, siding, flooring, ceilings).
   * exposure = face width actually covered by one course (e.g. 1x6 T&G ≈ 5-1/8").
   */
  function coverageEstimate({ sqft, t, w, exposure, forceQ }, opts = DEFAULTS) {
    const c = opts.coverage;
    const netLF = (sqft * 12) / exposure;
    const neededLF = netLF * (1 + c.wastePct / 100);
    // Coverage waste covers layout/cut-off; moulder waste (defects, snipe) still applies on top.
    const lin = linearEstimate({ t, w, linearFeet: neededLF, forceQ }, opts);
    return { netLF, neededLF, coverageWastePct: c.wastePct, ...lin };
  }

  /** Deep copy of DEFAULTS so a page can edit allowances without mutating the originals. */
  function cloneDefaults() { return JSON.parse(JSON.stringify(DEFAULTS)); }

  return { DEFAULTS, cloneDefaults, quarterTable, parseDim, toFraction, round, boardFeet, roughThickness, cutListEstimate, linearEstimate, coverageEstimate };
});
