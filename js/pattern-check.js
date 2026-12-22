/*
 * Pattern Check: all-pairs shape comparison of every traced profile in the
 * catalog, plus "is this new pattern already in there?".
 *
 * Rows that point at the same profile file are one profile run in several
 * sizes; they're listed as a family, not flagged. Different files that come
 * out the same shape are the possible duplicates.
 */
(async function () {
  const { esc, loadCSV } = FWWW;
  const $ = (id) => document.getElementById(id);
  const TIERS = ProfileMatch.TIERS;

  const rows = (await loadCSV("patterns")).filter((p) => p.pattern_no);
  const files = {};
  rows.filter((p) => p.profile).forEach((p) => (files[p.profile] = files[p.profile] || []).push(p));
  const items = [];
  await Promise.all(Object.entries(files).map(async ([file, list]) => {
    const o = await Profiles.loadOutline(file);
    if (o) items.push({ id: file, fp: o.fp, outline: o.outline, rows: list });
  }));
  items.sort((a, b) => a.rows[0].pattern_no.localeCompare(b.rows[0].pattern_no, undefined, { numeric: true }));
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));

  const nos = (it) => it === byId.__new ? `<span class="nos">Your pattern</span>` : `<span class="nos">${it.rows.map((r) =>
    `<a href="catalog.html?q=${encodeURIComponent(r.pattern_no)}">${esc(r.pattern_no)}</a>`).join(" ")}</span>`;
  const tierCls = (t) => "tier-" + (t ? t.key : "none");

  // ---- Report -----------------------------------------------------------
  const t0 = performance.now();
  const res = ProfileMatch.findDuplicates(items, { minSimilarity: 60, groupAt: 86 });
  const ms = performance.now() - t0;
  const untraced = rows.length - rows.filter((p) => p.profile && byId[p.profile]).length;

  $("stats").innerHTML = [
    [rows.length, "patterns in the catalog"],
    [items.length, "distinct traced profiles"],
    [res.compared.toLocaleString(), `pairs compared (${ms < 1 ? "<1" : Math.round(ms)} ms)`],
    [res.groups.length, "possible duplicate groups"],
    [untraced, "patterns with no traced profile yet"],
  ].map(([n, l]) => `<div><b>${n}</b>${l}</div>`).join("");

  const pairTable = (pairs) => `<div class="table-scroll"><table class="pairs">
    <thead><tr><th>Overlay</th><th>Match</th><th>Pattern</th><th>Compared with</th></tr></thead><tbody>
    ${pairs.map((p) => {
      const a = byId[p.a], b = byId[p.b];
      return `<tr><td>${Profiles.overlaySVG(a.outline, b.outline, p.mirrored)}</td>
        <td><span class="pct ${tierCls(p.tier)}">${Math.round(p.similarity)}%</span><br><span class="hint">${esc(p.tier.label)}${p.mirrored ? ", mirrored" : ""}</span></td>
        <td>${nos(a)}</td><td>${nos(b)}</td></tr>`;
    }).join("")}</tbody></table></div>`;

  let html = "";
  TIERS.forEach((t, i) => {
    const hi = i ? TIERS[i - 1].min : 101;
    const pairs = res.pairs.filter((p) => p.similarity >= t.min && p.similarity < hi);
    html += `<h3>${esc(t.label)} <span class="hint">(${t.min}%${i ? "–" + hi + "%" : " and up"})</span></h3>`;
    html += pairs.length ? pairTable(pairs)
      : `<p class="hint">${i ? "None." : "None: no two different traced profiles are the same shape."}</p>`;
  });
  const fams = items.filter((i) => i.rows.length > 1);
  html += `<h3>One profile, several sizes</h3>` + (fams.length
    ? `<ul>${fams.map((f) => `<li>${nos(f)} <span class="hint">(${esc(f.id)})</span></li>`).join("")}</ul>`
    : `<p class="hint">None.</p>`);
  $("report").innerHTML = html;

  // ---- Check a new pattern ---------------------------------------------
  $("nFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (f) { $("nText").value = await f.text(); check(); }
  });
  $("nGo").addEventListener("click", check);

  function check() {
    const pts = Profiles.parseOutline($("nText").value);
    if (!pts) { $("nOut").innerHTML = `<p class="verdict">Couldn't read a profile outline from that.</p><p class="hint">It needs a &lt;polygon&gt;, &lt;polyline&gt; or &lt;path&gt;, or at least three x,y points.</p>`; return; }
    const outline = Profiles.normalizeOutline(pts);
    byId.__new = { outline, rows: [{ pattern_no: "New" }] };   // so pairTable can draw it
    const fp = ProfileMatch.fingerprint(outline, { orient: false });
    const top = ProfileMatch.rank(fp, items, { limit: 6, minSimilarity: 1 });
    const best = top[0], name = (r) => esc(byId[r.id].rows.map((x) => x.pattern_no).join(", "));
    const verdict = !best || best.similarity < 60 ? "Looks new: nothing in the catalog is close to this shape."
      : best.similarity >= 86 ? `We probably already have this: it matches ${name(best)}.`
      : best.similarity >= 75 ? `Very close to ${name(best)}. Compare the overlay before adding it.`
      : `Related to ${name(best)}, but a different profile.`;
    $("nOut").innerHTML = `<p class="verdict">${verdict}</p>` +
      (top.length ? pairTable(top.map((r) => ({ ...r, a: "__new", b: r.id, tier: r.tier || { key: "none", label: "Different" } }))) : "");
  }
})();
