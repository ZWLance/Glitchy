/* Projects page: current + completed, from the projects sheet. images column: "a.jpg|b.jpg". */
(async function () {
  const { esc, openModal, loadCSV } = FWWW;
  const $ = (id) => document.getElementById(id);
  let rows = [];
  try { rows = (await loadCSV("projects")).filter((r) => r.title); }
  catch (e) { $("sections").innerHTML = `<div class="empty">Couldn't load projects. ${esc(e.message)}</div>`; return; }

  rows.forEach((r, i) => {
    r._i = i;
    r._current = /^current|progress|active/i.test(r.status);
    r._imgs = (r.images || "").split("|").map((s) => s.trim()).filter(Boolean);
  });

  const card = (p) => `
    <article class="card clickable" tabindex="0" data-i="${p._i}">
      <div class="card-media">
        ${p._imgs[0] ? `<img src="${esc(p._imgs[0])}" alt="${esc(p.title)}" loading="lazy">` : '<div class="wood-ph">Photos coming</div>'}
        <span class="badge ${p._current ? "current" : "completed"}">${p._current ? "In progress" : "Completed"}</span>
      </div>
      <div class="card-body">
        <h3>${esc(p.title)}</h3>
        <div class="meta">${esc(p.category)}${p.location ? " · " + esc(p.location) : ""}${p.year ? " · " + esc(p.year) : ""}</div>
      </div>
    </article>`;

  function render(f) {
    const groups = [["current", "On the bench now", rows.filter((r) => r._current)], ["completed", "Completed work", rows.filter((r) => !r._current)]];
    $("sections").innerHTML = groups
      .filter(([k, , list]) => (!f || f === k) && list.length)
      .map(([, title, list]) => `<section class="proj-section"><h2>${title}</h2><div class="grid">${list.map(card).join("")}</div></section>`)
      .join("") || `<div class="empty">No projects to show yet.</div>`;
  }

  $("filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    $("filters").querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b));
    render(b.dataset.f);
  });

  function detail(i) {
    const p = rows[i];
    openModal(`
      ${p._imgs[0] ? `<img class="hero-img" id="projMain" src="${esc(p._imgs[0])}" alt="">` : ""}
      <span class="badge ${p._current ? "current" : "completed"}" style="position:static;display:inline-block;margin-bottom:8px">${p._current ? "In progress" : "Completed"}</span>
      <h2>${esc(p.title)}</h2>
      <p class="meta">${[p.category, p.location, p.year].filter(Boolean).map(esc).join(" · ")}</p>
      <p>${esc(p.description)}</p>
      ${p._imgs.length > 1 ? `<div class="gallery">${p._imgs.map((s) => `<img src="${esc(s)}" alt="" loading="lazy">`).join("")}</div>` : ""}`);
    const main = document.getElementById("projMain");
    document.querySelectorAll(".gallery img").forEach((img) => img.addEventListener("click", () => { if (main) main.src = img.src; }));
  }
  $("sections").addEventListener("click", (e) => { const c = e.target.closest("[data-i]"); if (c) detail(+c.dataset.i); });
  $("sections").addEventListener("keydown", (e) => { if (e.key === "Enter") { const c = e.target.closest("[data-i]"); if (c) detail(+c.dataset.i); } });
  render("");
})();
