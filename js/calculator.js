/* Calculator page UI. All math lives in lumber-math.js. */
(function () {
  const L = LumberMath, F = (x) => L.toFraction(x), R = L.round;
  const { esc } = FWWW;
  const $ = (id) => document.getElementById(id);
  let opts = L.cloneDefaults();
  let mode = "cut";

  // ---------- Tabs ----------
  const tabs = document.querySelectorAll("[data-mode]");
  function setMode(m) {
    mode = m;
    tabs.forEach((t) => t.setAttribute("aria-selected", t.dataset.mode === m));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "p-" + m));
    calc();
  }
  tabs.forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode)));

  // ---------- Rough stock selects + reference table ----------
  function fillQ() {
    document.querySelectorAll(".qsel").forEach((s) => {
      const v = s.value;
      s.innerHTML = `<option value="">Auto (thinnest that works)</option>` +
        opts.quarters.map((r) => `<option value="${r.q}">${r.q}/4 — ${F(r.nominal)}" rough</option>`).join("");
      s.value = v;
    });
    // Thickest finished size follows the per-face cleanup setting.
    $("qTable").querySelector("tbody").innerHTML = L.quarterTable(opts).map((r) =>
      `<tr><td>${r.q}/4</td><td>${F(r.nominal)}"</td><td>${F(r.maxFinished)}"</td></tr>`).join("");
  }

  // ---------- Cut list rows ----------
  const sample = [["Table top", 1, "1", "6", "72"], ["Aprons", 4, "3/4", "4", "30"], ["Legs", 4, "1-3/4", "1-3/4", "29"]];
  function addRow(v = ["", 1, "3/4", "", ""]) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><input placeholder="Part" value="${esc(v[0])}"></td>
      <td><input inputmode="numeric" value="${v[1]}" style="width:60px"></td>
      <td><input value="${esc(v[2])}" style="width:80px"></td>
      <td><input value="${esc(v[3])}" style="width:80px"></td>
      <td><input value="${esc(v[4])}" style="width:80px"></td>
      <td><button class="del" aria-label="Remove part">×</button></td>`;
    $("cutRows").appendChild(tr);
  }
  $("addRow").addEventListener("click", () => { addRow(); calc(); });
  $("cutRows").addEventListener("click", (e) => { if (e.target.classList.contains("del")) { e.target.closest("tr").remove(); calc(); } });

  // ---------- Settings ----------
  const getPath = (o, p) => p.split(".").reduce((a, k) => a[k], o);
  const setPath = (o, p, v) => { const ks = p.split("."); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
  function fillSettings() {
    document.querySelectorAll("[data-set]").forEach((i) => (i.value = F(getPath(opts, i.dataset.set))));
    fillQ();
  }
  document.querySelector(".settings").addEventListener("input", (e) => {
    const i = e.target;
    if (i.dataset.set) { const v = L.parseDim(i.value); if (Number.isFinite(v)) setPath(opts, i.dataset.set, v); }
    if (i.dataset.set && i.dataset.set.startsWith("rough.")) fillQ();
    calc();
  });
  $("resetSet").addEventListener("click", () => { opts = L.cloneDefaults(); fillSettings(); calc(); });

  // ---------- Output helpers ----------
  const bf = (x) => `${R(x, 1).toLocaleString()} BF`;
  const cost = (x) => {
    const p = L.parseDim($("price").value);
    return Number.isFinite(p) && p > 0 ? `<tr><td>Estimated lumber cost</td><td>$${(x * p).toLocaleString(undefined, { maximumFractionDigits: 0 })}</td></tr>` : "";
  };
  const out = (html) => ($("result").innerHTML = html);

  function calcCut() {
    const pieces = [...$("cutRows").querySelectorAll("tr")].map((tr) => {
      const [label, qty, t, w, l] = [...tr.querySelectorAll("input")].map((i) => i.value);
      return { label: label || "Part", qty: +qty, t: L.parseDim(t), w: L.parseDim(w), l: L.parseDim(l) };
    }).filter((p) => p.qty > 0 && p.t > 0 && p.w > 0 && p.l > 0);
    if (!pieces.length) return out(`<h2>Your estimate</h2><p>Add at least one part with thickness, width and length.</p>`);
    const r = L.cutListEstimate(pieces, opts), a = r.allowances;
    out(`<h2>Your estimate</h2>
      <div class="big">${R(r.totalRoughBF, 1)}<small>board feet rough</small></div>
      <table>
        ${Object.entries(r.byStock).map(([k, v]) => `<tr><td>${k} rough stock</td><td>${bf(v)}</td></tr>`).join("")}
        <tr><td>Finished wood in the parts</td><td>${bf(r.finishedBF)}</td></tr>
        <tr><td>Yield (finished ÷ rough)</td><td>${R(r.finishedBF / r.totalRoughBF * 100, 0)}%</td></tr>
        ${cost(r.totalRoughBF)}
      </table>
      ${r.errors.length ? `<div class="warn">Too thick for the quarter table: ${r.errors.map(esc).join(", ")}. These need glue-ups or special-order stock.</div>` : ""}
      <details><summary>Show the math</summary><ol>
        ${r.rows.filter((x) => x.rough).map((x) => `<li><b>${esc(x.label)}</b> ×${x.qty}: ${F(x.t)}" finished → <b>${x.rough.q}/4</b> rough (${F(x.rough.nominal)}").
          ${F(x.w)}" + ${F(a.perEdge)}" each edge = ${F(x.roughW)}" wide, ${F(x.l)}" + ${F(a.lengthAllowance)}" = ${F(x.roughL)}" long.
          ${F(x.rough.nominal)} × ${F(x.roughW)} × ${F(x.roughL)} ÷ 144 × ${x.qty} = ${R(x.roughBF, 2)} BF</li>`).join("")}
        <li>Sum ${R(r.netRoughBF, 2)} BF × (1 + ${a.wastePct}% waste) = <b>${R(r.totalRoughBF, 2)} BF</b></li>
      </ol><p>Rough lumber is billed on nominal thickness: 4/4 counts as 1" even if it's sawn heavy.</p></details>`);
  }

  function linearOut(r, head, lead) {
    const a = r.allowances;
    if (!r.rough) return out(`<h2>Your estimate</h2><div class="warn">That thickness is beyond our quarter table — call us about glued-up or timber stock.</div>`);
    out(`<h2>Your estimate</h2>
      <div class="big">${R(r.totalRoughBF, 1)}<small>board feet of ${r.rough.q}/4 rough</small></div>
      <table>
        ${head}
        <tr><td>Footage to run (with waste + setup)</td><td>${R(r.runLF, 0).toLocaleString()} LF</td></tr>
        <tr><td>Blank size</td><td>${r.rough.q}/4 × ${F(r.blankW)}"</td></tr>
        <tr><td>Rough BF per finished LF</td><td>${R(r.bfPerLF, 3)}</td></tr>
        <tr><td>Yield</td><td>${R(r.yieldPct, 0)}%</td></tr>
        ${cost(r.totalRoughBF)}
      </table>
      <details><summary>Strips per rough board</summary>
        <table>${r.stripsPer.map((s) => `<tr><td>${s.boardW}" wide board</td><td>${s.strips} strip${s.strips === 1 ? "" : "s"}</td></tr>`).join("")}</table>
        <p>Random-width rough stock rarely rips evenly — the BF figure assumes average waste from edges.</p></details>
      <details><summary>Show the math</summary><ol>
        ${lead}
        <li>Finished ${F(r.blankW - a.widthAllowance)}" + ${F(a.perEdge)}" each edge = <b>${F(r.blankW)}"</b> blank; + ${F(a.ripKerf)}" kerf = ${F(r.pitch)}" of board width per strip.</li>
        <li>Thickness: ${F(r.rough.nominal)}" rough − ${F(r.allowances.perFace)}" each face → up to ${F(r.rough.maxFinished)}" finished, so <b>${r.rough.q}/4</b>.</li>
        <li>Footage × (1 + ${a.wastePct}%) + ${a.setupLF} LF setup = ${R(r.runLF, 1)} LF.</li>
        <li>${F(r.rough.nominal)}" × ${F(r.pitch)}" × 12" ÷ 144 = ${R(r.bfPerLF, 4)} BF per LF.</li>
        <li>${R(r.runLF, 1)} LF × ${R(r.bfPerLF, 4)} = <b>${R(r.totalRoughBF, 1)} BF</b></li>
      </ol></details>`);
  }

  function calcLinear() {
    const t = L.parseDim($("lT").value), w = L.parseDim($("lW").value), lf = L.parseDim($("lLF").value);
    if (!(t > 0 && w > 0 && lf > 0)) return out(`<h2>Your estimate</h2><p>Enter the finished thickness, width and footage.</p>`);
    const r = L.linearEstimate({ t, w, linearFeet: lf, forceQ: $("lQ").value }, opts);
    linearOut(r, `<tr><td>Finished footage</td><td>${lf.toLocaleString()} LF</td></tr>`, "");
  }

  function calcArea() {
    const sq = L.parseDim($("aSq").value), t = L.parseDim($("aT").value), w = L.parseDim($("aW").value);
    let e = L.parseDim($("aE").value);
    if (!Number.isFinite(e)) e = w - 0.375;
    if (!(sq > 0 && t > 0 && w > 0 && e > 0)) return out(`<h2>Your estimate</h2><p>Enter the area, board size and exposed face.</p>`);
    const r = L.coverageEstimate({ sqft: sq, t, w, exposure: e, forceQ: $("aQ").value }, opts);
    linearOut(r,
      `<tr><td>Finished boards needed</td><td>${R(r.neededLF, 0).toLocaleString()} LF</td></tr>`,
      `<li>${sq} sq ft × 12 ÷ ${F(e)}" exposure = ${R(r.netLF, 1)} LF; + ${r.coverageWastePct}% layout waste = <b>${R(r.neededLF, 1)} LF</b> of finished board.</li>`);
  }

  function calc() { ({ cut: calcCut, linear: calcLinear, area: calcArea })[mode](); }
  document.querySelector(".calc").addEventListener("input", (e) => { if (!e.target.closest(".settings")) calc(); });
  document.querySelector(".calc").addEventListener("change", (e) => { if (e.target.tagName === "SELECT") calc(); });

  // ---------- Init (supports links from the catalog: ?mode=linear&t=11/16&w=4-5/8&pattern=CR-145) ----------
  sample.forEach(addRow);
  fillSettings();
  const qs = new URLSearchParams(location.search);
  if (qs.get("t")) $("lT").value = $("aT").value = qs.get("t");
  if (qs.get("w")) $("lW").value = $("aW").value = qs.get("w");
  if (qs.get("pattern")) {
    $("patternNote").hidden = false;
    $("patternNote").textContent = `Sizes filled in from pattern ${qs.get("pattern")}.`;
  }
  setMode(["cut", "linear", "area"].includes(qs.get("mode")) ? qs.get("mode") : "cut");
})();
