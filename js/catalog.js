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

  const media = (p) => p.image
    ? `<img src="${esc(p.image)}" alt="${esc(p.name)} profile" loading="lazy">`
    : Profiles.profileSVG(p);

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

  function showDetail(no) {
    const p = all.find((x) => x.pattern_no === no); if (!p) return;
    const calc = `calculator.html?mode=linear&t=${encodeURIComponent(p.thickness)}&w=${encodeURIComponent(p.width)}&pattern=${encodeURIComponent(p.pattern_no)}`;
    const quote = `contact.html?pattern=${encodeURIComponent(p.pattern_no + " — " + p.name)}`;
    openModal(`
      <div class="modal-grid">
        <div class="drawing">${p.image ? `<img src="${esc(p.image)}" alt="">` : Profiles.profileSVG(p, { dims: true })}
          ${p.image ? "" : '<p class="hint" style="text-align:center">Representative drawing — request a full-size profile sheet for exact detail.</p>'}</div>
        <div>
          <div class="pno">${esc(p.pattern_no)}</div>
          <h2>${esc(p.name)}</h2>
          <p>${esc(p.description)}</p>
          <table class="spec">
            <tr><th>Category</th><td>${esc(p.category)}</td></tr>
            ${p.style ? `<tr><th>Style</th><td>${esc(p.style)}</td></tr>` : ""}
            <tr><th>Finished size</th><td>${esc(p.thickness)}" × ${esc(p.width)}"</td></tr>
            <tr><th>Rough stock</th><td>${(() => { const r = LumberMath.roughThickness(p._t); return r ? r.q + "/4" : "Special order"; })()}</td></tr>
          </table>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a class="btn" href="${quote}">Request a quote</a>
            <a class="btn ghost" href="${calc}">Estimate lumber</a>
          </div>
        </div>
      </div>`);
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
})();
