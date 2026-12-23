// node tests/profile-match.test.js
const assert = require("assert");
const M = require("../js/profile-match.js");
const real = require("./fixtures/real-profiles.json").profiles;

const pts = (p) => p.points.split(" ").map((s) => { const [x, y] = s.split(",").map(Number); return [x, -y]; });
const fp = Object.fromEntries(real.map((p) => [p.id, M.fingerprint(pts(p))]));
const sim = (a, b) => M.compare(a, b).similarity;
let n = 0; const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("a profile matches itself 100%", () => assert.ok(sim(fp["WM-163"], fp["WM-163"]) > 99.99));

t("thicker/wider copy is the same profile (any size can be run)", () => {
  const big = M.fingerprint(pts(real[0]).map(([x, y]) => [x * 1.6, y * 2.3]));
  assert.ok(sim(fp["WM-163"], big) > 99.9);
});

t("rotated drawing (sprung vs flat) is the same profile", () => {
  const a = 0.7, rot = pts(real[3]).map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
  assert.ok(sim(fp["WM-4048"], M.fingerprint(rot)) > 99.9);
});

t("mirrored drawing is the same profile", () => {
  const m = M.fingerprint(pts(real[1]).map(([x, y]) => [-x, y]));
  assert.ok(sim(fp["WM-164"], m) > 99.9);
});

// Re-trace: every point moved at random by up to ±tol inches (real size from the fixture).
const L = require("../js/lumber-math.js");
function retraceRaw(p, tol) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const q = pts(p), xs = M.orient(q).map((v) => v[0]);
  const unitsPerInch = (Math.max(...xs) - Math.min(...xs)) / L.parseDim(p.size.split(" x ")[1]);
  return q.map(([x, y]) => [x + rnd() * tol * unitsPerInch, y + rnd() * tol * unitsPerInch]);
}
function retrace(p, tol) {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const q = pts(p), xs = M.orient(q).map((v) => v[0]);
  const unitsPerInch = (Math.max(...xs) - Math.min(...xs)) / L.parseDim(p.size.split(" x ")[1]);
  return M.fingerprint(q.map(([x, y]) => [x + rnd() * tol * unitsPerInch, y + rnd() * tol * unitsPerInch]));
}

t("same pattern traced twice (±1/64 in.) reads as Same profile", () => {
  for (const p of real) {
    const c = M.compare(fp[p.id], retrace(p, 1 / 64));
    assert.strictEqual(c.tier && c.tier.key, "same", p.id + " got " + c.similarity.toFixed(1));
  }
});

t("a sloppy re-trace (±1/32 in.) is still flagged for review", () => {
  for (const p of real) {
    const c = M.compare(fp[p.id], retrace(p, 1 / 32));
    assert.ok(c.similarity >= 75, p.id + " got " + c.similarity.toFixed(1));
  }
});

t("different standard base caps are not flagged as the same", () => {
  for (const [a, b] of [["WM-163", "WM-164"], ["WM-163", "WM-166"], ["WM-164", "WM-166"]]) {
    const s = sim(fp[a], fp[b]);
    assert.ok(s < 75, `${a} vs ${b} = ${s.toFixed(1)}`);
  }
});

t("the two crown families are different profiles", () => assert.ok(sim(fp["WM-4048"], fp["WM-70"]) < 75));

t("crown never matches base cap", () => {
  for (const c of ["WM-4048", "WM-70"]) for (const b of ["WM-163", "WM-164", "WM-166"]) assert.ok(sim(fp[c], fp[b]) < 60, `${c} vs ${b}`);
});

t("findDuplicates groups a re-listed pattern and leaves the rest alone", () => {
  const items = real.map((p) => ({ id: p.id, fp: fp[p.id] }));
  // Same knife run thinner and wider: resize along the board, not the drawing.
  items.push({ id: "DUP-of-70", fp: M.fingerprint(M.orient(pts(real[4])).map(([x, y]) => [x * 1.3, y * 0.8])) });
  const r = M.findDuplicates(items, { minSimilarity: 60 });
  assert.strictEqual(r.compared, 15);
  assert.deepStrictEqual(r.groups.map((g) => g.slice().sort()), [["DUP-of-70", "WM-70"]]);
});

t("rank puts the true match first", () => {
  const items = real.map((p) => ({ id: p.id, fp: fp[p.id] }));
  const q = M.fingerprint(pts(real[2]).map(([x, y]) => [y, x]));   // WM-166, drawn lying down
  assert.strictEqual(M.rank(q, items, { minSimilarity: 0 })[0].id, "WM-166");
});

// ---- Knife edges ----
const edge = Object.fromEntries(real.map((p) => [p.id, M.edgeFingerprint(pts(p))]));

t("edge: same pattern traced twice (±1/64 in.) reads as Same", () => {
  for (const p of real) {
    const e = M.edgeFingerprint(retraceRaw(p, 1 / 64));
    const c = M.compareEdge(edge[p.id], e);
    assert.ok(c.similarity >= 86, p.id + " got " + c.similarity.toFixed(1));
  }
});

t("edge: different patterns never read as Same", () => {
  for (let i = 0; i < real.length; i++) for (let j = i + 1; j < real.length; j++) {
    const s = M.compareEdge(edge[real[i].id], edge[real[j].id]).similarity;
    assert.ok(s < 86, `${real[i].id} vs ${real[j].id} = ${s.toFixed(1)}`);
  }
});

t("2,300 patterns compare in a reasonable time", () => {
  const base = real.map((p) => fp[p.id]);
  const items = Array.from({ length: 2300 }, (_, i) => ({ id: i, fp: base[i % 5] }));
  const t0 = Date.now(); M.findDuplicates(items, { minSimilarity: 101 }); const ms = Date.now() - t0;
  console.log(`   (${(2300 * 2299 / 2).toLocaleString()} pairs in ${ms} ms)`);
  assert.ok(ms < 60000);
});

console.log(`\n${n} tests passed`);
