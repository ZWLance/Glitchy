// node tests/knife-trace.test.js
// Builds fake scans and phone photos of knives ground to the shop's real
// profiles, then checks that tracing measures them and matches them back.
const assert = require("assert");
const K = require("../js/knife-trace.js");
const M = require("../js/profile-match.js");
const real = require("./fixtures/real-profiles.json").profiles;

const pts = (p) => p.points.split(" ").map((s) => { const [x, y] = s.split(",").map(Number); return [x, -y]; });
const catalogEdge = Object.fromEntries(real.map((p) => [p.id, M.edgeFingerprint(pts(p))]));

// A knife ground to a moulding: flat back, straight sides, cutting edge =
// the moulding face upside down, taken straight from the traced outline at
// 240 points. Inches, y up.
function faceOf(id) {
  const o = M.orient(pts(real.find((p) => p.id === id)));
  const xs = o.map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs), N = 240, f = [];
  for (let i = 0; i < N; i++) {
    const x = x0 + ((i + 0.5) / N) * (x1 - x0); let top = -Infinity;
    for (let k = 0; k < o.length; k++) {
      const a = o[k], b = o[(k + 1) % o.length];
      if ((a[0] <= x) !== (b[0] <= x)) top = Math.max(top, a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
    }
    f.push(top);
  }
  const lo = Math.min(...f), hi = Math.max(...f);
  return f.map((v) => (v - lo) / (hi - lo));
}
function knife(id, width, body = 1.0, depth = 0.35) {
  const e = faceOf(id), n = e.length;
  const top = e.map((v, i) => [((i + 0.5) / n) * width, body + depth * (1 - v)]);
  const left = top[0][1], right = top[n - 1][1];
  return [[0, 0], [width, 0], [width, right], ...top.slice().reverse(), [0, left]];
}
const square = (s = 1) => [[0, 0], [s, 0], [s, s], [0, s]];
const place = (poly, dx, dy, deg = 0) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return poly.map(([x, y]) => [x * c - y * s + dx, x * s + y * c + dy]);
};

// Rasterise shapes (inches, y up) into an RGBA image, painted in order.
// A shape is a polygon (drawn in fg) or { poly, v } with its own grey.
// 4 sub-rows per pixel with exact horizontal coverage gives soft,
// scanner-like edges.
function render({ wIn, hIn, dpi, shapes, bg = 236, fg = 70, warp = null, light = 0, noise = 6 }) {
  const w = Math.round(wIn * dpi), h = Math.round(hIn * dpi);
  const val = new Float32Array(w * h).fill(bg);
  for (const sh of shapes) {
    const poly = Array.isArray(sh) ? sh : sh.poly, v = Array.isArray(sh) ? fg : sh.v;
    const cover = new Float32Array(w * h);
    const P = poly.map(([x, y]) => (warp ? warp([x * dpi, (hIn - y) * dpi]) : [x * dpi, (hIn - y) * dpi]));
    let ymin = Infinity, ymax = -Infinity; P.forEach((p) => { ymin = Math.min(ymin, p[1]); ymax = Math.max(ymax, p[1]); });
    for (let y = Math.max(0, Math.floor(ymin)); y < Math.min(h, Math.ceil(ymax) + 1); y++) for (let sub = 0; sub < 4; sub++) {
      const yy = y + (sub + 0.5) / 4, xs = [];
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length];
        if ((a[1] <= yy) !== (b[1] <= yy)) xs.push(a[0] + ((yy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, xs[k]), x1 = Math.min(w, xs[k + 1]);
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const c = Math.min(x + 1, x1) - Math.max(x, x0);
          if (c > 0) cover[y * w + x] += c / 4;
        }
      }
    }
    for (let i = 0; i < val.length; i++) if (cover[i] > 0) { const c = Math.min(1, cover[i]); val[i] = val[i] * (1 - c) + v * c; }
  }
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const shade = 1 - light * (x / w) - light * 0.5 * (y / h);           // lamp off to one side
    const g = val[i] * shade + rnd() * noise;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g; data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

// The printed knife mat on a darker bench: paper corner at (ox, oy), y up.
function matShapes(ox, oy) {
  const { paperW, paperH, inset, size } = K.MAT, sq = (cx, cy) => place(square(size), cx - size / 2, cy - size / 2);
  return [
    { poly: place([[0, 0], [paperW, 0], [paperW, paperH], [0, paperH]], ox, oy), v: 236 },
    { poly: sq(ox + inset, oy + inset), v: 15 }, { poly: sq(ox + paperW - inset, oy + inset), v: 15 },
    { poly: sq(ox + paperW - inset, oy + paperH - inset), v: 15 }, { poly: sq(ox + inset, oy + paperH - inset), v: 15 },
  ];
}
const widthOf = (k) => { const xs = M.orientKnife(k.outline).map((p) => p[0]); return Math.max(...xs) - Math.min(...xs); };

const catItems = real.map((p) => ({ id: p.id, ef: catalogEdge[p.id] }));
const bestCatalog = (k) => M.rankEdges(M.edgeFingerprint(k.outline, { knife: true, invert: true }), catItems, { minSimilarity: 0 })[0];
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("scanner, one knife: size within 1/64\" and matched to L-WM163", () => {
  const W = 1.375;
  const img = render({ wIn: 4, hIn: 3, dpi: 300, shapes: [place(knife("WM-163", W), 1.2, 0.8, 12)] });
  const r = K.analyze(img, { dpi: 300 });
  assert.strictEqual(r.knives.length, 1);
  const k = r.knives[0], o = M.orientKnife(k.outline);
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...ys) - Math.min(...ys);
  console.log(`   width ${width.toFixed(4)}" (true ${W}), height ${height.toFixed(4)}" (true 1.35)`);
  assert.ok(Math.abs(width - W) < 1 / 64, "width " + width);
  assert.ok(Math.abs(height - 1.35) < 1 / 64, "height " + height);
  const b = bestCatalog(k);
  assert.strictEqual(b.id, "WM-163"); assert.ok(b.similarity >= 86, "similarity " + b.similarity.toFixed(1));
});

t("scanner, three knives: the WM-163 pair matches, the WM-70 knife doesn't", () => {
  const img = render({ wIn: 8.5, hIn: 5, dpi: 300, shapes: [
    place(knife("WM-163", 1.375, 1.1), 0.6, 0.6, 3),
    place(knife("WM-163", 1.375, 0.85), 2.8, 0.7, -8),           // mate, reground shorter
    place(knife("WM-70", 2.75, 1.0, 0.45), 7.2, 1.0, 90),        // stood on end
  ] });
  const r = K.analyze(img, { dpi: 300 });
  assert.strictEqual(r.knives.length, 3);
  const ef = r.knives.map((k) => M.edgeFingerprint(k.outline, { knife: true }));
  const byCat = r.knives.map((k) => bestCatalog(k).id);
  const [a, b] = [0, 1, 2].filter((i) => byCat[i] === "WM-163");
  const c = [0, 1, 2].find((i) => byCat[i] === "WM-70");
  assert.ok(a !== undefined && b !== undefined && c !== undefined, byCat.join());
  assert.ok(M.compareEdge(ef[a], ef[b]).similarity >= 86, "pair " + M.compareEdge(ef[a], ef[b]).similarity);
  assert.ok(M.compareEdge(ef[a], ef[c]).similarity < 60);
});

t("dark background (scanner lid open on black cloth) works too", () => {
  const img = render({ wIn: 4, hIn: 3, dpi: 300, bg: 25, fg: 190, shapes: [place(knife("WM-166", 1.25), 1, 0.8, -20)] });
  const r = K.analyze(img, { dpi: 300 });
  assert.strictEqual(r.darkOnLight, false);
  assert.strictEqual(bestCatalog(r.knives[0]).id, "WM-166");
});

t("phone photo of the knife mat: strong tilt, uneven light, darker bench; widths within 1/64\"", () => {
  // A real camera's perspective: the far end of the sheet looks narrower and
  // the picture is skewed (phone not square to the bench). Bench shows round the mat.
  const wIn = 10, hIn = 12.5, dpi = 150, W = wIn * dpi, H = hIn * dpi;
  const tilt = K.homography([[0, 0], [W, 0], [W, H], [0, H]], [[W * 0.1, H * 0.05], [W * 0.93, 0], [W, H], [0, H * 0.96]]);
  const img = render({ wIn, hIn, dpi, bg: 95, warp: tilt, light: 0.2, noise: 8, shapes: [
    ...matShapes(0.75, 0.75),
    place(knife("WM-4048", 5, 1.2, 0.3), 2.2, 2.6, 0),
    place(knife("WM-163", 1.375, 1.1), 2.5, 6.5, 15),
    place(knife("WM-70", 2.75, 1.0, 0.45), 5.0, 7.0, -10),
  ] });
  const r = K.analyze(img, {});
  assert.strictEqual(r.scale && r.scale.source, "mat");
  assert.strictEqual(r.knives.length, 3, "knives " + r.knives.length);
  const want = { "WM-4048": 5, "WM-163": 1.375, "WM-70": 2.75 };
  for (const k of r.knives) {
    const id = bestCatalog(k).id, w = widthOf(k);
    console.log(`   ${id}: width ${w.toFixed(4)}" (true ${want[id]}), match ${bestCatalog(k).similarity.toFixed(1)}%`);
    assert.ok(want[id] && Math.abs(w - want[id]) < 1 / 64, id + " width " + w.toFixed(3));
    assert.ok(bestCatalog(k).similarity >= 86, id);
  }
});

t("phone photo straight down with one loose 1\" square: width within 1/32\"", () => {
  const img = render({ wIn: 7, hIn: 4, dpi: 150, light: 0.2, noise: 8, shapes: [
    place(knife("WM-4048", 5, 1.2, 0.3), 0.6, 0.5, 2),
    { poly: place(square(1), 5.6, 2.6), v: 15 },
  ] });
  const r = K.analyze(img, {});
  assert.strictEqual(r.scale.source, "square");
  assert.strictEqual(r.knives.length, 1);
  const w = widthOf(r.knives[0]);
  console.log(`   width ${w.toFixed(4)}" (true 5)`);
  assert.ok(Math.abs(w - 5) < 1 / 32, "width " + w.toFixed(3));
});

t("the knife mat prints as letter size with four corner squares", () => {
  const svg = K.matSVG();
  assert.ok(/width="8.5in" height="11in"/.test(svg));
  assert.strictEqual((svg.match(/<rect x=/g) || []).length, 4);
});

t("reads DPI from PNG and JPEG scan files; ignores a phone's 72", () => {
  const png = (ppm) => {
    const b = new Uint8Array(8 + 25 + 21 + 12), dv = new DataView(b.buffer);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    dv.setUint32(8, 13); b.set([73, 72, 68, 82], 12);                         // IHDR
    dv.setUint32(33, 9); b.set([112, 72, 89, 115], 37);                       // pHYs
    dv.setUint32(41, ppm); dv.setUint32(45, ppm); b[49] = 1;
    return b.buffer;
  };
  assert.strictEqual(K.readDPI(png(Math.round(600 / 0.0254))), 600);
  const jpg = (unit, d) => {
    const b = new Uint8Array(24), dv = new DataView(b.buffer);
    b.set([0xff, 0xd8, 0xff, 0xe0]); dv.setUint16(4, 16); b.set([74, 70, 73, 70, 0, 1, 1], 6);
    b[13] = unit; dv.setUint16(14, d); dv.setUint16(16, d); b.set([0xff, 0xda], 20);
    return b.buffer;
  };
  assert.strictEqual(K.readDPI(jpg(1, 300)), 300);
  assert.strictEqual(K.readDPI(jpg(1, 72)), null);
});

console.log(`\n${n} tests passed`);
