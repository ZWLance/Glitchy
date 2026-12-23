/*
 * Knife tracing: find moulder knives in a scan or photo and return their
 * outlines in inches.
 * ------------------------------------------------------------
 * Pure image math on { width, height, data (RGBA) }, so it runs in the
 * browser and in Node for tests.
 *
 * 1. Grey levels. Whichever shade covers most of the picture is the
 *    background, which decides whether the knives are darker (white scanner
 *    lid, paper) or lighter (black cloth) than it.
 * 2. Uneven light (phone photos, a lamp to one side) is flattened by fitting
 *    a smooth curved surface to the background and measuring each pixel
 *    against that, not against one global value.
 * 3. Otsu's method picks the cut-off between background and steel. Specks
 *    are removed, small gaps closed and holes (bolt slots) filled.
 * 4. Each separate blob is a knife, except solid near-square blobs (the
 *    mat's corner marks, or a loose reference square).
 * 5. Outlines are traced around each blob and simplified.
 * 6. Scale, in order of preference:
 *    - the printed knife mat (a black square in each corner of a letter
 *      sheet): its four marks give scale *and* perspective, so a phone held
 *      a little off square is straightened out across the whole sheet;
 *    - one loose 1" square: scale only, for photos taken straight down;
 *    - the scanner's dots-per-inch.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KnifeTrace = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- Grey + background ---------------------------------------------------

  function toGray(img) {
    const { width: w, height: h, data } = img, g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    return g;
  }

  function borderMedian(g, w, h) {
    const v = [], ring = Math.max(2, Math.round(Math.min(w, h) * 0.01));
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      if (x < ring || y < ring || x >= w - ring || y >= h - ring) v.push(g[y * w + x]);
    }
    v.sort((a, b) => a - b);
    return v[v.length >> 1];
  }

  function otsu(values, mask) {
    const hist = new Float64Array(256);
    let n = 0;
    for (let i = 0; i < values.length; i++) {
      if (mask && !mask[i]) continue;
      hist[Math.max(0, Math.min(255, values[i] | 0))]++; n++;
    }
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, t = 0;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = n - wB; if (!wF) break;
      sB += i * hist[i];
      const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; t = i; }
    }
    return t;
  }

  // Least-squares quadratic surface z = a + bx + cy + dx² + exy + fy² through
  // the background pixels (sampled), x and y scaled to 0–1.
  function fitSurface(g, w, h, isBg) {
    const A = Array.from({ length: 6 }, () => new Float64Array(6)), B = new Float64Array(6);
    const step = Math.max(1, Math.round(Math.sqrt((w * h) / 40000)));
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      const i = y * w + x; if (!isBg[i]) continue;
      const u = x / w, v = y / h, f = [1, u, v, u * u, u * v, v * v];
      for (let r = 0; r < 6; r++) { B[r] += f[r] * g[i]; for (let c = 0; c < 6; c++) A[r][c] += f[r] * f[c]; }
    }
    const k = solve(A.map((r) => Array.from(r)), Array.from(B));
    if (!k) return null;
    return (x, y) => { const u = x / w, v = y / h; return k[0] + k[1] * u + k[2] * v + k[3] * u * u + k[4] * u * v + k[5] * v * v; };
  }

  // Gaussian elimination with partial pivoting. Returns null if singular.
  function solve(A, b) {
    const n = b.length;
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c]; if (!f) continue;
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const x = new Array(n);
    for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
    return x;
  }

  // ---- Mask clean-up -------------------------------------------------------

  // Square-window dilate (grow) or erode (shrink) of a 0/1 mask, radius r.
  function morph(m, w, h, r, grow) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    const pass = (src, dst, len, count, idx) => {
      for (let line = 0; line < count; line++) {
        let s = 0;
        const at = (k) => src[idx(line, k)];
        for (let k = 0; k < Math.min(r, len); k++) s += at(k);
        for (let k = 0; k < len; k++) {
          if (k + r < len) s += at(k + r);
          if (k - r - 1 >= 0) s -= at(k - r - 1);
          const win = Math.min(len - 1, k + r) - Math.max(0, k - r) + 1;
          dst[idx(line, k)] = grow ? (s > 0 ? 1 : 0) : (s === win ? 1 : 0);
        }
      }
    };
    pass(m, tmp, w, h, (y, x) => y * w + x);
    pass(tmp, out, h, w, (x, y) => y * w + x);
    return out;
  }

  // Fill holes: the background is the largest open area (the paper or the
  // scanner lid); every smaller pocket of background (a bolt slot, the gap
  // inside a hook) becomes part of the blob around it. Using the largest area
  // rather than "touches the picture edge" matters when a bench shows all
  // the way round the mat.
  function fillHoles(m, w, h) {
    const lab = new Int32Array(w * h), sizes = [0];
    for (let s = 0; s < m.length; s++) {
      if (m[s] || lab[s]) continue;
      const id = sizes.length, stack = [s]; lab[s] = id; let n = 0;
      while (stack.length) {
        const i = stack.pop(), x = i % w; n++;
        const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1];
        for (const j of nb) if (j >= 0 && !m[j] && !lab[j]) { lab[j] = id; stack.push(j); }
      }
      sizes.push(n);
    }
    let big = 1; for (let k = 2; k < sizes.length; k++) if (sizes[k] > sizes[big]) big = k;
    const out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = m[i] || lab[i] !== big ? 1 : 0;
    return out;
  }

  function components(m, w, h, minArea) {
    const lab = new Int32Array(w * h), comps = [];
    let id = 0;
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || lab[s]) continue;
      id++;
      const stack = [s]; lab[s] = id;
      let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, edge = false;
      while (stack.length) {
        const i = stack.pop(), x = i % w, y = (i / w) | 0;
        area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
        const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
        for (const j of nb) if (j >= 0 && m[j] && !lab[j]) { lab[j] = id; stack.push(j); }
      }
      if (area >= minArea) comps.push({ id, area, x0, y0, x1, y1, touchesEdge: edge, start: s });
    }
    return { lab, comps };
  }

  // ---- Outline tracing -------------------------------------------------------

  // Moore-neighbour boundary trace, clockwise on screen. Returns pixel centres.
  const DX = [-1, -1, 0, 1, 1, 1, 0, -1], DY = [0, -1, -1, -1, 0, 1, 1, 1];   // W NW N NE E SE S SW
  const dirOf = (dx, dy) => { for (let d = 0; d < 8; d++) if (DX[d] === dx && DY[d] === dy) return d; return 0; };

  function trace(lab, w, h, id, start) {
    const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && lab[y * w + x] === id;
    const sx = start % w, sy = (start / w) | 0;
    const pts = [[sx, sy]];
    let x = sx, y = sy, back = 0, first = -1;
    const cap = 8 * w * h;
    for (let step = 0; step < cap; step++) {
      let found = -1;
      for (let k = 1; k <= 8; k++) { const d = (back + k) % 8; if (inside(x + DX[d], y + DY[d])) { found = d; break; } }
      if (found < 0) break;                                    // a single pixel
      if (x === sx && y === sy) { if (first < 0) first = found; else if (found === first) break; }
      const prev = (found + 7) % 8, bx = x + DX[prev], by = y + DY[prev];
      x += DX[found]; y += DY[found];
      back = dirOf(bx - x, by - y);
      if (!(x === sx && y === sy)) pts.push([x, y]);
    }
    return pts;
  }

  // Douglas–Peucker simplification of a closed outline.
  function simplify(pts, eps) {
    if (pts.length < 4) return pts.slice();
    // Split at the two points farthest apart so the closed loop becomes two open runs.
    let a = 0, b = 0, best = -1;
    for (let i = 0; i < pts.length; i += Math.max(1, pts.length >> 7)) {
      for (let j = 0; j < pts.length; j += Math.max(1, pts.length >> 7)) {
        const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2;
        if (d > best) { best = d; a = Math.min(i, j); b = Math.max(i, j); }
      }
    }
    const run = (s) => {
      if (s.length < 3) return s;
      const keep = new Uint8Array(s.length); keep[0] = keep[s.length - 1] = 1;
      const stack = [[0, s.length - 1]];
      while (stack.length) {
        const [i, j] = stack.pop();
        const [x1, y1] = s[i], [x2, y2] = s[j], L = Math.hypot(x2 - x1, y2 - y1) || 1e-9;
        let far = -1, fd = eps;
        for (let k = i + 1; k < j; k++) {
          const d = Math.abs((y2 - y1) * s[k][0] - (x2 - x1) * s[k][1] + x2 * y1 - y2 * x1) / L;
          if (d > fd) { fd = d; far = k; }
        }
        if (far > 0) { keep[far] = 1; stack.push([i, far], [far, j]); }
      }
      return s.filter((_, k) => keep[k]);
    };
    const r1 = run(pts.slice(a, b + 1)), r2 = run(pts.slice(b).concat(pts.slice(0, a + 1)));
    return r1.slice(0, -1).concat(r2.slice(0, -1));
  }

  function polyArea(p) { let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; } return s / 2; }

  // ---- Reference square ----------------------------------------------------

  // A blob is the reference square if its outline simplifies to 4 corners
  // with nearly equal sides and nearly right angles, and it is solid.
  function asSquare(outline, area) {
    const per = outline.reduce((s, p, i) => s + Math.hypot(p[0] - outline[(i + 1) % outline.length][0], p[1] - outline[(i + 1) % outline.length][1]), 0);
    const q = simplify(outline, per * 0.03);
    if (q.length !== 4) return null;
    const sides = q.map((p, i) => Math.hypot(q[(i + 1) % 4][0] - p[0], q[(i + 1) % 4][1] - p[1]));
    if (Math.max(...sides) / Math.min(...sides) > 1.35) return null;
    for (let i = 0; i < 4; i++) {
      const p = q[(i + 3) % 4], c = q[i], n = q[(i + 1) % 4];
      const a1 = Math.atan2(p[1] - c[1], p[0] - c[0]), a2 = Math.atan2(n[1] - c[1], n[0] - c[0]);
      const ang = Math.abs(Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2))) * 180 / Math.PI;
      if (Math.abs(ang - 90) > 22) return null;
    }
    const fill = area / Math.abs(polyArea(q));
    if (fill < 0.85 || fill > 1.15) return null;
    return { corners: refineCorners(outline, q) || q, score: Math.max(...sides) / Math.min(...sides) };
  }

  /**
   * Sharpen the square's corners: fit a straight line along each side (all
   * its traced pixels, leaving out the rounded ends), push it out half a
   * pixel (the trace runs through pixel centres, just inside the true edge),
   * and intersect neighbouring sides. Good to a small fraction of a pixel,
   * which matters because a 1" square may be only ~150 pixels across.
   */
  function refineCorners(outline, q) {
    const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
    const lines = [];
    for (let k = 0; k < 4; k++) {
      const A = q[k], B = q[(k + 1) % 4], dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
      const pts = outline.filter(([x, y]) => {
        const t = ((x - A[0]) * dx + (y - A[1]) * dy) / L2;
        const d = Math.abs((x - A[0]) * dy - (y - A[1]) * dx) / L;
        return t > 0.15 && t < 0.85 && d < Math.max(2, L * 0.04);
      });
      if (pts.length < 5) return null;
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      let sxx = 0, syy = 0, sxy = 0;
      pts.forEach(([x, y]) => { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); });
      const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(a), uy = Math.sin(a);
      let nx = -uy, ny = ux;                                    // normal, turned to point away from the centre
      if ((mx - cx) * nx + (my - cy) * ny < 0) { nx = -nx; ny = -ny; }
      lines.push({ px: mx + nx * 0.5, py: my + ny * 0.5, ux, uy });
    }
    const out = [];
    for (let k = 0; k < 4; k++) {
      const l1 = lines[(k + 3) % 4], l2 = lines[k];            // side ending at corner k, side starting at it
      const det = l1.ux * -l2.uy - l1.uy * -l2.ux;
      if (Math.abs(det) < 1e-9) return null;
      const t = ((l2.px - l1.px) * -l2.uy - (l2.py - l1.py) * -l2.ux) / det;
      out.push([l1.px + l1.ux * t, l1.py + l1.uy * t]);
    }
    return out;
  }

  // Homography mapping 4 source points onto 4 destination points.
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solve(A, b);
    if (!h) return null;
    return ([x, y]) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
  }

  // ---- Knife mat -------------------------------------------------------------

  /**
   * The printable knife mat: US letter, a solid black square in each corner.
   * Square centres sit 0.9" in from each paper edge, so they are
   * dx = 6.7" apart across and dy = 9.2" apart down. Print at 100%.
   */
  const MAT = { paperW: 8.5, paperH: 11, inset: 0.9, size: 0.75, dx: 6.7, dy: 9.2 };

  /** The mat as an SVG document, sized in inches for printing. */
  function matSVG() {
    const { paperW: W, paperH: H, inset: i, size: s } = MAT;
    const sq = (cx, cy) => `<rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" fill="#000"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}in" height="${H}in" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#fff"/>
  ${sq(i, i)}${sq(W - i, i)}${sq(W - i, H - i)}${sq(i, H - i)}
  <g font-family="sans-serif" fill="#999" font-size="0.13">
    <text x="${W / 2}" y="${H - 0.55}" text-anchor="middle">Knife photo mat. Print at 100% (Actual size), not "Fit to page".</text>
    <text x="${W / 2}" y="${H - 0.35}" text-anchor="middle">Check: the square centres should be 6-11/16" apart across and 9-3/16" apart down.</text>
  </g>
</svg>`;
  }

  // Centre of a square seen in perspective: where its diagonals cross.
  function diagCenter(c) {
    const [a, b, cc, d] = c;
    const x1 = a[0], y1 = a[1], x2 = cc[0], y2 = cc[1], x3 = b[0], y3 = b[1], x4 = d[0], y4 = d[1];
    const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(den) < 1e-9) return [(x1 + x2) / 2, (y1 + y2) / 2];
    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
    return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
  }

  // Four squares laid out like the mat: the four whose centres span the
  // biggest quadrilateral. Returns centres ordered top-left, top-right,
  // bottom-right, bottom-left of the mat (as printed), or null.
  function findMat(squares) {
    if (squares.length < 4) return null;
    const list = squares.slice(0, 10);
    let best = null;
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++)
      for (let c = b + 1; c < list.length; c++) for (let d = c + 1; d < list.length; d++) {
        const four = [list[a], list[b], list[c], list[d]];
        const cx = four.reduce((s, q) => s + q.center[0], 0) / 4, cy = four.reduce((s, q) => s + q.center[1], 0) / 4;
        four.sort((p, q) => Math.atan2(p.center[1] - cy, p.center[0] - cx) - Math.atan2(q.center[1] - cy, q.center[0] - cx));
        const area = Math.abs(polyArea(four.map((q) => q.center)));
        if (!best || area > best.area) best = { area, four };
      }
    let f = best.four;                                   // clockwise on screen
    const d = (i, j) => Math.hypot(f[i].center[0] - f[j].center[0], f[i].center[1] - f[j].center[1]);
    // Sides alternate short (across, 6.7") and long (down, 9.2"); start on a short one.
    if (d(0, 1) + d(2, 3) > d(1, 2) + d(3, 0)) f = [f[1], f[2], f[3], f[0]];
    const ratio = (d(1, 2) + d(3, 0)) / (d(0, 1) + d(2, 3));
    if (Math.abs(ratio - MAT.dy / MAT.dx) > 0.45) return null;     // generous: perspective bends it
    return { centers: f.map((q) => q.center), squares: f };
  }

  // Least-squares affine map (no perspective) from 4+ points.
  function affine(src, dst) {
    const A = Array.from({ length: 3 }, () => [0, 0, 0]), bx = [0, 0, 0], by = [0, 0, 0];
    src.forEach(([x, y], i) => {
      const f = [x, y, 1];
      for (let r = 0; r < 3; r++) { bx[r] += f[r] * dst[i][0]; by[r] += f[r] * dst[i][1]; for (let c = 0; c < 3; c++) A[r][c] += f[r] * f[c]; }
    });
    const kx = solve(A.map((r) => r.slice()), bx), ky = solve(A.map((r) => r.slice()), by);
    if (!kx || !ky) return null;
    return ([x, y]) => [kx[0] * x + kx[1] * y + kx[2], ky[0] * x + ky[1] * y + ky[2]];
  }

  // ---- DPI from the file ---------------------------------------------------

  /**
   * Dots per inch stored in a JPEG (JFIF or EXIF) or PNG (pHYs) file, or
   * null. Phones write a meaningless 72, so anything under 100 is ignored.
   */
  function readDPI(buf) {
    const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const ok = (d) => (d >= 100 && d <= 4800 ? Math.round(d) : null);
    if (b[0] === 0x89 && b[1] === 0x50) {                      // PNG
      for (let p = 8; p + 8 < b.length;) {
        const len = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]);
        if (type === "pHYs" && b[p + 16] === 1) return ok(dv.getUint32(p + 8) * 0.0254);
        if (type === "IDAT") break;
        p += 12 + len;
      }
      return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) {                      // JPEG
      for (let p = 2; p + 4 < b.length;) {
        if (b[p] !== 0xff) break;
        const m = b[p + 1], len = dv.getUint16(p + 2);
        if (m === 0xe0 && String.fromCharCode(...b.slice(p + 4, p + 8)) === "JFIF") {
          const unit = b[p + 11], xd = dv.getUint16(p + 12);
          if (unit === 1) { const d = ok(xd); if (d) return d; }
          if (unit === 2) { const d = ok(xd * 2.54); if (d) return d; }
        }
        if (m === 0xe1 && String.fromCharCode(...b.slice(p + 4, p + 8)) === "Exif") {
          const d = exifDPI(dv, p + 10); if (d) return ok(d);
        }
        if (m === 0xda) break;
        p += 2 + len;
      }
    }
    return null;
  }

  function exifDPI(dv, t) {
    try {
      const le = dv.getUint16(t) === 0x4949, u16 = (o) => dv.getUint16(t + o, le), u32 = (o) => dv.getUint32(t + o, le);
      const ifd = u32(4), n = u16(ifd);
      let xr = null, unit = 2;
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12, tag = u16(e);
        if (tag === 0x011a) { const o = u32(e + 8); xr = u32(o) / u32(o + 4); }
        if (tag === 0x0128) unit = u16(e + 8);
      }
      if (!xr) return null;
      return unit === 3 ? xr * 2.54 : xr;
    } catch (e) { return null; }
  }

  // ---- Main ----------------------------------------------------------------

  /**
   * analyze(img, { dpi, squareInches = 1 })
   *   img: { width, height, data } (RGBA, as from canvas getImageData)
   *   dpi: pixels per inch of *this* image (after any downscaling), or null
   * Returns { scale, reference, knives, threshold, darkOnLight }.
   * Each knife: { outline (inches, y up, or pixels if no scale), outlinePx,
   *               widthIn, heightIn, touchesEdge, areaPx }.
   */
  function analyze(img, opts = {}) {
    const { width: w, height: h } = img;
    const g = toGray(img);
    // Background = whichever side of a global cut-off covers more of the
    // picture (the paper or scanner lid), not the picture's border: in a phone
    // shot the border is often the bench around the mat.
    const t0 = otsu(g);
    let light = 0; for (let i = 0; i < g.length; i++) if (g[i] > t0) light++;
    const darkOnLight = opts.darkOnLight ?? light >= g.length / 2;
    const sgn = darkOnLight ? 1 : -1;
    const bg0 = borderMedian(g, w, h);

    // First pass: the global cut-off, just to know roughly which pixels are background.
    const isBg0 = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) isBg0[i] = darkOnLight ? g[i] > t0 : g[i] < t0;
    const surf = fitSurface(g, w, h, isBg0);

    // Second pass: distance from the fitted background.
    const diff = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      diff[i] = Math.max(0, sgn * ((surf ? surf(x, y) : bg0) - g[i]));
    }
    const t = Math.max(otsu(diff), 20);
    let m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) m[i] = diff[i] > t ? 1 : 0;

    // One-pixel clean-up only: specks are dropped by size below, and a bigger
    // radius would round off the sharp tips of a knife's profile.
    const r = 1;
    m = morph(morph(m, w, h, r, false), w, h, r, true);   // open: drop specks
    m = morph(morph(m, w, h, r, true), w, h, r, false);   // close: bridge tiny gaps
    m = fillHoles(m, w, h);

    const minArea = Math.max(80, w * h * 0.0008);
    const { lab, comps } = components(m, w, h, minArea);
    const blobs = comps.map((c) => {
      const px = trace(lab, w, h, c.id, c.start);
      return { ...c, px, simple: simplify(px, 0.6) };
    });

    // Squares: the four corner marks of the printed knife mat, or one loose
    // reference square.
    const squares = [];
    for (const bl of blobs) {
      if (bl.touchesEdge) continue;
      const sq = asSquare(bl.px, bl.area);
      if (sq) squares.push({ ...sq, blob: bl, center: diagCenter(sq.corners) });
    }

    let toInches = null, scale = null, reference = null;
    const used = new Set();
    const mat = !opts.ignoreSquare && findMat(squares);
    if (mat) {
      // Perspective from marks ~7" x 9" apart: a phone held off square is
      // straightened out across the whole sheet.
      const H = homography(mat.centers, [[0, MAT.dy], [MAT.dx, MAT.dy], [MAT.dx, 0], [0, 0]]);
      if (H) {
        toInches = H; scale = { source: "mat" };
        mat.squares.forEach((q) => used.add(q.blob));
        reference = { corners: mat.centers, squares: mat.squares.map((q) => q.corners) };
      }
    }
    if (!toInches && squares.length && !opts.ignoreSquare) {
      // One loose square: scale (and any squash) only. Perspective from a 1"
      // square is too shaky to stretch across a 5" knife, so a photo used
      // this way must be taken straight down.
      const sq = squares.reduce((m, q) => (q.score < m.score ? q : m));
      const side = opts.squareInches || 1;
      const A = affine(sq.corners, [[0, side], [side, side], [side, 0], [0, 0]]);
      if (A) { toInches = A; scale = { source: "square", inches: side }; used.add(sq.blob); reference = { corners: sq.corners }; }
    }
    if (!toInches && opts.dpi > 0) {
      const d = opts.dpi;
      toInches = ([x, y]) => [x / d, -y / d];
      scale = { source: "dpi", dpi: d };
    }

    const knives = blobs.filter((bl) => !used.has(bl) && !(mat && bl.touchesEdge)).map((bl) => {
      const outline = toInches ? bl.simple.map(toInches) : bl.simple.map(([x, y]) => [x, -y]);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      outline.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
      return { outline, outlinePx: bl.simple, widthIn: toInches ? x1 - x0 : null, heightIn: toInches ? y1 - y0 : null, touchesEdge: bl.touchesEdge, areaPx: bl.area, box: [bl.x0, bl.y0, bl.x1, bl.y1] };
    }).sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);

    return { scale, reference, knives, threshold: t, darkOnLight, mask: opts.keepMask ? m : undefined };
  }

  return { analyze, readDPI, simplify, homography, matSVG, MAT, otsu, trace };
});
