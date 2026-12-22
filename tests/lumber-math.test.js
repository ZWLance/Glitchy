// Run: node tests/lumber-math.test.js
const L = require("../js/lumber-math.js");
const assert = require("assert");
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} ≉ ${b}`);

// parsing
near(L.parseDim("3/4"), 0.75); near(L.parseDim("1-1/2"), 1.5); near(L.parseDim('1 1/2"'), 1.5);
near(L.parseDim("2.25"), 2.25); assert.ok(Number.isNaN(L.parseDim("abc")));
assert.strictEqual(L.toFraction(1.5625), "1-9/16"); assert.strictEqual(L.toFraction(0.75), "3/4");
assert.strictEqual(L.toFraction(2), "2"); assert.strictEqual(L.toFraction(0.999), "1");

// board feet: 1" x 12" x 12" = 1 BF; 2x6x96 = 8 BF
near(L.boardFeet(1, 12, 12), 1); near(L.boardFeet(2, 6, 96), 8);

// rough thickness selection
assert.strictEqual(L.roughThickness(0.75).q, 4);
// shop rule: 1/8" off each face → 4/4 yields 3/4", 5/4 yields 1", 8/4 yields 1-3/4"
assert.strictEqual(L.roughThickness(13 / 16).q, 5);
assert.strictEqual(L.roughThickness(1).q, 5);
assert.strictEqual(L.roughThickness(1.0625).q, 6);
assert.strictEqual(L.roughThickness(1.75).q, 8);
near(L.quarterTable().find((r) => r.q === 4).maxFinished, 0.75);
// the 2x4 example: 1/4" off each edge → 4" rough finishes 3-1/2" wide
near(4 - 2 * L.DEFAULTS.rough.perEdge, 3.5);
assert.strictEqual(L.roughThickness(1.5).q, 8);
assert.strictEqual(L.roughThickness(5), null);
assert.strictEqual(L.roughThickness(0.75, L.DEFAULTS, 8).q, 8);

// cut list: one 3/4 x 5-1/2 x 48 piece → 4/4 rough 6" x 50" = 2.0833 BF, +20% = 2.5
const c = L.cutListEstimate([{ qty: 1, t: 0.75, w: 5.5, l: 48 }]);
near(c.netRoughBF, (1 * 6 * 50) / 144); near(c.totalRoughBF, (300 / 144) * 1.2);

// linear: 11/16 x 4-5/8 crown, 100 LF → 4/4; blank 4-5/8 + 1/2 = 5-1/8, + 1/8 kerf = 5-1/4 pitch
const m = L.linearEstimate({ t: 11 / 16, w: 4.625, linearFeet: 100 });
assert.strictEqual(m.rough.q, 4); near(m.blankW, 5.125); near(m.pitch, 5.25); near(m.runLF, 125);
near(m.bfPerLF, 5.25 / 12); near(m.totalRoughBF, 125 * 5.25 / 12);
assert.strictEqual(m.stripsPer.find((s) => s.boardW === 10).strips, 1);
assert.strictEqual(m.stripsPer.find((s) => s.boardW === 12).strips, 2);

// coverage: 100 sqft with 5.125" exposure → 234.15 LF net, +10%
const cv = L.coverageEstimate({ sqft: 100, t: 0.75, w: 5.5, exposure: 5.125 });
near(cv.netLF, 1200 / 5.125); near(cv.neededLF, (1200 / 5.125) * 1.1);

// defaults are not mutated via clone
const o = L.cloneDefaults(); o.cutList.wastePct = 0; o.rough.perFace = 1 / 32; assert.strictEqual(L.DEFAULTS.cutList.wastePct, 20);
// minimum cleanup (1/32" a face) for stock that's already flat: 4/4 can finish at 15/16"
assert.strictEqual(L.roughThickness(15 / 16, o).q, 4); assert.strictEqual(L.DEFAULTS.rough.perFace, 1 / 8);
console.log("lumber-math: all tests passed");
