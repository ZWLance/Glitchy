/* Inventory page: reads the inventory sheet (local CSV or published Google Sheet). */
(async function () {
  const { esc, debounce, openModal, loadCSV, C } = FWWW;
  const $ = (id) => document.getElementById(id);
  const state = { q: "", cat: "", species: "", avail: "instock" };

  // Normalise status text from the sheet into a badge class.
  const statusClass = (s) => {
    s = (s || "").toLowerCase();
    if (/sold|out/.test(s)) return "sold";
    if (/low|limited/.test(s)) return "low";
    if (/order|coming/.test(s)) return "order";
    return "";
  };
  const inStock = (it) => !/sold|out/i.test(it.status) && !(it.quantity !== "" && +it.quantity <= 0 && !/order/i.test(it.status));

  let items = [];
  try {
    items = (await loadCSV("inventory")).filter((r) => r.item);
  } catch (e) {
    $("grid").innerHTML = `<div class="empty">Inventory is temporarily unavailable — please call us. <br><small>${esc(e.message)}</small></div>`;
    return;
  }

  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))].sort();
  [...new Set(items.map((i) => i.species).filter(Boolean))].sort()
    .forEach((s) => $("species").insertAdjacentHTML("beforeend", `<option>${esc(s)}</option>`));

  function renderChips() {
    $("cats").innerHTML = ["", ...cats].map((c) =>
      `<button class="chip" data-cat="${esc(c)}" aria-pressed="${state.cat === c}">${c ? esc(c) : "All"}</button>`).join("");
  }
  $("cats").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    state.cat = b.dataset.cat; renderChips(); render();
  });

  const money = (v) => (v === "" || isNaN(+v) ? "" : "$" + (+v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const priceLine = (it) => it.price ? `${money(it.price)} <span class="meta">${esc(it.price_unit || "")}</span>` : `<span class="meta">Call for price</span>`;
  const qtyLine = (it) => it.quantity !== "" ? `${(+it.quantity).toLocaleString()} ${esc(it.unit || "")} on hand` : "";

  function render() {
    const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = items.filter((it) =>
      (!state.cat || it.category === state.cat) &&
      (!state.species || it.species === state.species) &&
      (state.avail !== "instock" || inStock(it) || /order/i.test(it.status)) &&
      terms.every((t) => [it.item, it.species, it.dimensions, it.notes, it.category, it.id].join(" ").toLowerCase().includes(t)));
    $("count").textContent = `${list.length} item${list.length === 1 ? "" : "s"}`;
    $("grid").innerHTML = list.length ? list.map((it) => `
      <article class="card clickable" tabindex="0" data-id="${esc(it.id)}">
        <div class="card-media">
          ${it.image ? `<img src="${esc(it.image)}" alt="${esc(it.item)}" loading="lazy">` : `<div class="wood-ph">${esc(it.species || "Photo coming")}</div>`}
          <span class="badge ${statusClass(it.status)}">${esc(it.status || "Available")}</span>
        </div>
        <div class="card-body">
          <h3>${esc(it.item)}</h3>
          <div class="meta">${esc(it.dimensions)}</div>
          <div class="meta">${qtyLine(it)}</div>
          <div class="price">${priceLine(it)}</div>
        </div>
      </article>`).join("") : `<div class="empty">Nothing matches right now. Ask us — new stock comes in regularly.</div>`;
  }

  function detail(id) {
    const it = items.find((x) => x.id === id); if (!it) return;
    openModal(`<div class="modal-grid">
        <div class="card-media" style="border-radius:10px">${it.image ? `<img src="${esc(it.image)}" alt="">` : `<div class="wood-ph">${esc(it.species)}</div>`}</div>
        <div>
          <div class="pno" style="color:var(--cedar);font-weight:700">${esc(it.id)}</div>
          <h2>${esc(it.item)}</h2>
          <table class="spec">
            <tr><th>Species</th><td>${esc(it.species)}</td></tr>
            <tr><th>Size</th><td>${esc(it.dimensions)}</td></tr>
            <tr><th>On hand</th><td>${qtyLine(it) || "—"}</td></tr>
            <tr><th>Price</th><td>${priceLine(it)}</td></tr>
            <tr><th>Status</th><td>${esc(it.status)}</td></tr>
            ${it.notes ? `<tr><th>Notes</th><td>${esc(it.notes)}</td></tr>` : ""}
          </table>
          <a class="btn" href="contact.html?subject=${encodeURIComponent("Quote — lumber from inventory")}&pattern=${encodeURIComponent(it.id + " — " + it.item)}">Ask about this item</a>
        </div></div>`);
  }
  $("grid").addEventListener("click", (e) => { const c = e.target.closest("[data-id]"); if (c) detail(c.dataset.id); });
  $("grid").addEventListener("keydown", (e) => { if (e.key === "Enter") { const c = e.target.closest("[data-id]"); if (c) detail(c.dataset.id); } });
  $("q").addEventListener("input", debounce((e) => { state.q = e.target.value; render(); }));
  $("species").addEventListener("change", (e) => { state.species = e.target.value; render(); });
  $("avail").addEventListener("change", (e) => { state.avail = e.target.value; render(); });

  $("updated").textContent = C.data.inventory.startsWith("http")
    ? "Inventory updates live from our stock sheet."
    : "Quantities are updated regularly; call to confirm before driving out.";
  renderChips();
  render();
})();
