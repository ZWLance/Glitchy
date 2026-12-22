/* Pattern catalog: search, filter, paginate, detail view. Handles thousands of rows client-side. */
(async function () {
  const { esc, debounce, openModal, loadCSV } = FWWW;
  const PER_PAGE = 48;
  const $ = (id) => document.getElementById(id);
  const state = { q: "", cat: "", style: "", maxW: NaN, sort: "no", page: 1 };

  let all = [];
  try {
    all = (await loadCSV("patterns")).filter((p) => p.pattern_no);
  } catch (e) {
    $("grid").innerHTML = `<div class="empty">Couldn't load the catalog. ${esc(e.message)}</div>`;
    return;
  }
  all.forEach((p) => {
    p._w = LumberMath.parseDim(p.width);
    p._t = LumberMath.parseDim(p.thickness);
    p._hay = [p.pattern_no, p.name, p.category, p.style, p.description].join(" ").toLowerCase();
  });

  // Category chips with counts, styles dropdown
  const counts = all.reduce((m, p) => ((m[p.category] = (m[p.category] || 0) + 1), m), {});
  const cats = Object.keys(counts).sort();
  const chip = (val, label, n) => `<button class="chip" data-cat="${esc(val)}" aria-pressed="${state.cat === val}">${esc(label)}<span class="count">${n}</span></button>`;
  function renderChips() {
    $("cats").innerHTML = chip("", "All", all.length) + cats.map((c) => chip(c, c, counts[c])).join("");
  }
  $("cats").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    state.cat = b.dataset.cat; state.page = 1; renderChips(); render();
  });
  [...new Set(all.map((p) => p.style).filter(Boolean))].sort()
    .forEach((s) => $("style").insertAdjacentHTML("beforeend", `<option>${esc(s)}</option>`));

  // Deep-link support: catalog.html?cat=Crown%20Moulding&q=ogee
  const qs = new URLSearchParams(location.search);
  if (qs.get("cat")) state.cat = qs.get("cat");
  if (qs.get("q")) $("q").value = state.q = qs.get("q");

  const sorters = {
    no: (a, b) => a.pattern_no.localeCompare(b.pattern_no, undefined, { numeric: true }),
    name: (a, b) => a.name.localeCompare(b.name),
    w: (a, b) => (a._w || 0) - (b._w || 0),
    wd: (a, b) => (b._w || 0) - (a._w || 0),
    t: (a, b) => (a._t || 0) - (b._t || 0),
  };

  function filtered() {
    const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    return all
      .filter((p) => (!state.cat || p.category === state.cat)
        && (!state.style || p.style === state.style)
        && (!Number.isFinite(state.maxW) || p._w <= state.maxW)
        && terms.every((t) => p._hay.includes(t)))
      .sort(sorters[state.sort]);
  }

  // Traced outlines (profile column) load in the background; cards redraw
  // from them when ready, and they feed the "Similar patterns" check.
  const traced = all.filter((p) => p.profile);
  const outlinesReady = Promise.all(traced.map(async (p) => {
    const o = await Profiles.loadOutline(p.profile);
    if (o) { p._ol = o.outline; p._fp = o.fp; }
  }));

  const media = (p) => p.image
    ? `<img src="${esc(p.image)}" alt="${esc(p.name)} profile" loading="lazy">`
    : Profiles.profileSVG(p, { outline: p._ol });

  // Similar patterns for one pattern: other sizes cut from the same traced
  // profile, then the closest other profiles by shape.
  function similarHTML(p) {
    if (!p._fp) {
      return `<p class="hint">No traced profile is on file for this pattern yet, so it can't be compared by shape.</p>`;
    }
    const link = (x) => `<button type="button" class="chip" data-goto="${esc(x.pattern_no)}">${esc(x.pattern_no)} <span class="count">${esc(x.thickness)}" × ${esc(x.width)}"</span></button>`;
    const sizes = all.filter((x) => x !== p && x.profile === p.profile);
    const byFile = {};
    all.forEach((x) => { if (x._fp && x.profile !== p.profile) (byFile[x.profile] = byFile[x.profile] || []).push(x); });
    const items = Object.entries(byFile).map(([id, rows]) => ({ id, fp: rows[0]._fp, rows }));
    const ranked = ProfileMatch.rank(p._fp, items, { limit: 5, minSimilarity: 60 });
    let html = "";
    if (sizes.length) html += `<p><strong>Same profile, other sizes</strong></p><div class="chips">${sizes.map(link).join("")}</div>`;
    html += ranked.length
      ? `<p><strong>Similar profiles</strong></p><ul class="similar">${ranked.map((r) => {
          const rows = items.find((i) => i.id === r.id).rows;
          return `<li>${Profiles.overlaySVG(p._ol, rows[0]._ol, r.mirrored)}
            <div><b>${Math.round(r.similarity)}%</b> ${esc(r.tier.label.toLowerCase())}<br>${rows.map(link).join(" ")}</div></li>`;
        }).join("")}</ul><p class="hint">Solid: this pattern. Dashed: the other one, stretched to the same box.</p>`
      : `<p class="hint">No other traced profile is close to this shape.</p>`;
    return html;
  }

  function render() {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    state.page = Math.min(state.page, pages);
    const slice = list.slice((state.page - 1) * PER_PAGE, state.page * PER_PAGE);
    $("count").textContent = `${list.length.toLocaleString()} pattern${list.length === 1 ? "" : "s"}` +
      (list.length > PER_PAGE ? ` · page ${state.page} of ${pages}` : "");
    $("grid").innerHTML = slice.length
      ? slice.map((p) => `
        <article class="card clickable pattern" tabindex="0" data-no="${esc(p.pattern_no)}">
          <div class="card-media">${media(p)}</div>
          <div class="card-body">
            <div class="pno">${esc(p.pattern_no)}</div>
            <h3>${esc(p.name)}</h3>
            <div class="meta">${esc(p.thickness)}" × ${esc(p.width)}" · ${esc(p.category)}</div>
          </div>
        </article>`).join("")
      : `<div class="empty">No patterns match. Try fewer words or a different category.</div>`;
    renderPager(pages);
  }

  function renderPager(pages) {
    const el = $("pager");
    if (pages <= 1) { el.innerHTML = ""; return; }
    const p = state.page, nums = new Set([1, pages, p - 1, p, p + 1, p - 2, p + 2].filter((n) => n >= 1 && n <= pages));
    let last = 0, html = `<button data-p="${p - 1}" ${p === 1 ? "disabled" : ""}>‹</button>`;
    [...nums].sort((a, b) => a - b).forEach((n) => {
      if (n - last > 1) html += `<button disabled>…</button>`;
      html += `<button data-p="${n}" ${n === p ? 'aria-current="page"' : ""}>${n}</button>`;
      last = n;
    });
    el.innerHTML = html + `<button data-p="${p + 1}" ${p === pages ? "disabled" : ""}>›</button>`;
  }
  $("pager").addEventListener("click", (e) => {
    const b = e.target.closest("[data-p]"); if (!b || b.disabled) return;
    state.page = +b.dataset.p; render();
    $("count").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // Detail view. Every pattern can be run at any thickness/width and with a
  // tapered (raked) face, so the drawing, rough stock and links follow the
  // customer's custom size live.
  function showDetail(no) {
    const p = all.find((x) => x.pattern_no === no); if (!p) return;
    const F = LumberMath.toFraction;
    openModal(`
      <div class="modal-grid">
        <div>
          <div class="drawing" id="dDraw"></div>
          <p class="hint" style="text-align:center" id="dNote"></p>
        </div>
        <div>
          <div class="pno">${esc(p.pattern_no)}</div>
          <h2>${esc(p.name)}</h2>
          <p>${esc(p.description)}</p>
          <table class="spec">
            <tr><th>Category</th><td>${esc(p.category)}</td></tr>
            ${p.style ? `<tr><th>Style</th><td>${esc(p.style)}</td></tr>` : ""}
            <tr><th>Standard size</th><td>${esc(p.thickness)}" × ${esc(p.width)}"</td></tr>
          </table>
          <fieldset class="custom">
            <legend>Make it your size</legend>
            <p class="hint" style="margin-top:0">Any pattern can be run thicker, thinner, wider or narrower — or with a tapered face.</p>
            <div class="field-row">
              <div class="field"><label for="cT">Thickness</label><input id="cT" value="${esc(p.thickness)}"></div>
              <div class="field"><label for="cW">Width</label><input id="cW" value="${esc(p.width)}"></div>
            </div>
            <label class="check"><input type="checkbox" id="cTaper"> Tapered (raked) face</label>
            <div class="field" id="cTopWrap" hidden>
              <label for="cTop">Thickness at the top edge</label><input id="cTop">
              <div class="hint">The bottom stays at full thickness, so a chair or vacuum hits the plain bottom before the detailed top. <span id="cAngle"></span></div>
            </div>
          </fieldset>
          <table class="spec"><tr><th>Rough stock needed</th><td id="dRough"></td></tr></table>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a class="btn" id="dQuote">Request a quote</a>
            <a class="btn ghost" id="dCalc">Estimate lumber</a>
          </div>
          <section class="similar-wrap" id="dSimilar"><h3>Similar patterns</h3><p class="hint">Checking…</p></section>
        </div>
      </div>`);

    const el = (id) => document.getElementById(id);
    if (p.image) {
      el("dDraw").innerHTML = `<img src="${esc(p.image)}" alt="${esc(p.name)} profile">`;
    }
    function update() {
      const t = LumberMath.parseDim(el("cT").value), w = LumberMath.parseDim(el("cW").value);
      const ok = t > 0 && w > 0;
      const tapered = el("cTaper").checked;
      el("cTopWrap").hidden = !tapered;
      let top = tapered ? LumberMath.parseDim(el("cTop").value) : NaN;
      if (tapered && !(top > 0 && top < t)) top = NaN;
      const custom = ok && (Math.abs(t - p._t) > 1e-6 || Math.abs(w - p._w) > 1e-6 || top > 0);
      if (!p.image && ok) {
        el("dDraw").innerHTML = Profiles.profileSVG({ ...p, thickness: t, width: w }, { dims: true, topT: top, outline: p._ol });
      }
      el("dNote").textContent = p.image ? "" : custom
        ? "Your custom size, drawn to scale. Final detail is confirmed on a profile sheet before the run."
        : p._ol ? "Drawn from our traced profile, to scale."
        : "Representative drawing — request a full-size profile sheet for exact detail.";
      el("cAngle").textContent = top > 0
        ? `Face slope ≈ ${(Math.atan((t - top) / w) * 180 / Math.PI).toFixed(1)}° from the wall.` : "";
      const r = ok ? LumberMath.roughThickness(t) : null;
      el("dRough").textContent = !ok ? "—" : r ? `${r.q}/4` : "Glue-up or special-order stock";
      const size = ok ? `${F(t)}" × ${F(w)}"` + (top > 0 ? `, tapered to ${F(top)}" at the top` : "") : "";
      const label = `${p.pattern_no} — ${p.name}` + (custom ? ` (custom ${size})` : "");
      el("dQuote").href = `contact.html?pattern=${encodeURIComponent(label)}`;
      el("dCalc").href = `calculator.html?mode=linear&t=${encodeURIComponent(ok ? F(t) : p.thickness)}&w=${encodeURIComponent(ok ? F(w) : p.width)}&pattern=${encodeURIComponent(p.pattern_no + (custom ? " (custom size)" : ""))}`;
    }
    ["cT", "cW", "cTop"].forEach((id) => el(id).addEventListener("input", update));
    el("cTaper").addEventListener("change", () => {
      if (el("cTaper").checked && !el("cTop").value) {
        // Sensible starting point: top edge 3/16" thinner than the bottom.
        const t = LumberMath.parseDim(el("cT").value);
        if (t > 0.375) el("cTop").value = F(t - 0.1875);
      }
      update();
    });
    update();
    outlinesReady.then(() => {
      const box = el("dSimilar"); if (!box) return;
      box.innerHTML = `<h3>Similar patterns</h3>` + similarHTML(p);
      box.addEventListener("click", (e) => { const b = e.target.closest("[data-goto]"); if (b) showDetail(b.dataset.goto); });
      update();
    });
  }
  $("grid").addEventListener("click", (e) => { const c = e.target.closest("[data-no]"); if (c) showDetail(c.dataset.no); });
  $("grid").addEventListener("keydown", (e) => { if (e.key === "Enter") { const c = e.target.closest("[data-no]"); if (c) showDetail(c.dataset.no); } });

  $("q").addEventListener("input", debounce((e) => { state.q = e.target.value; state.page = 1; render(); }));
  $("style").addEventListener("change", (e) => { state.style = e.target.value; state.page = 1; render(); });
  $("maxW").addEventListener("input", debounce((e) => { state.maxW = LumberMath.parseDim(e.target.value); state.page = 1; render(); }));
  $("sort").addEventListener("change", (e) => { state.sort = e.target.value; render(); });
  const setView = (list) => {
    $("results").classList.toggle("list-view", list);
    $("vGrid").setAttribute("aria-pressed", !list); $("vList").setAttribute("aria-pressed", list);
  };
  $("vGrid").onclick = () => setView(false);
  $("vList").onclick = () => setView(true);

  renderChips();
  render();
  outlinesReady.then(render);
})();
