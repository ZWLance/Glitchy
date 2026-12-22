/*
 * Shared site code: header/footer injection, CSV loading, helpers.
 * Every page includes config.js then this file.
 */
(function () {
  const C = window.FWWW_CONFIG;

  const NAV = [
    ["index.html", "Home"],
    ["inventory.html", "Inventory"],
    ["projects.html", "Projects"],
    ["moulder.html", "The Moulder"],
    ["catalog.html", "Pattern Catalog"],
    ["calculator.html", "Lumber Calculator"],
    ["contact.html", "Contact"],
  ];

  const ICONS = {
    facebook:
      '<path d="M14 8h3V4h-3c-2.8 0-5 2.2-5 5v2H7v4h2v9h4v-9h3l1-4h-4V9c0-.6.4-1 1-1z"/>',
    instagram:
      '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.2"/>',
    youtube:
      '<path d="M22 8.2a3 3 0 0 0-2.1-2.1C18 5.6 12 5.6 12 5.6s-6 0-7.9.5A3 3 0 0 0 2 8.2 31 31 0 0 0 1.6 12 31 31 0 0 0 2 15.8a3 3 0 0 0 2.1 2.1c1.9.5 7.9.5 7.9.5s6 0 7.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .4-3.8 31 31 0 0 0-.4-3.8zM10 15V9l5.2 3L10 15z"/>',
    tiktok:
      '<path d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-1.8-2.5V9.7a5.7 5.7 0 1 0 4.9 5.7V9.1a7.3 7.3 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6z"/>',
    pinterest:
      '<path d="M12 2a10 10 0 0 0-3.6 19.3c-.1-.8-.2-2 0-2.9l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.4 1.8-2.4.9 0 1.3.6 1.3 1.4 0 .9-.5 2.1-.8 3.3-.2 1 .5 1.8 1.5 1.8 1.8 0 3.1-1.9 3.1-4.6 0-2.4-1.7-4.1-4.2-4.1-2.9 0-4.5 2.1-4.5 4.4 0 .9.3 1.8.8 2.3l.1.4-.3 1.1c0 .2-.2.2-.4.1-1.3-.6-2.1-2.5-2.1-4 0-3.3 2.4-6.3 6.9-6.3 3.6 0 6.4 2.6 6.4 6 0 3.6-2.3 6.5-5.4 6.5-1 0-2-.5-2.4-1.2l-.6 2.5c-.2.9-.9 2.1-1.3 2.8A10 10 0 1 0 12 2z"/>',
  };

  function socialLinks(cls) {
    return Object.entries(C.social || {})
      .filter(([, url]) => url)
      .map(
        ([name, url]) =>
          `<a class="${cls}" href="${url}" target="_blank" rel="noopener" aria-label="${name}">
             <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">${ICONS[name] || ""}</svg>
           </a>`
      )
      .join("");
  }

  function renderHeader() {
    const el = document.getElementById("site-header");
    if (!el) return;
    const here = location.pathname.split("/").pop() || "index.html";
    el.innerHTML = `
      <header class="site-header">
        <a class="brand" href="index.html">
          <span class="brand-badge"><img src="images/logo.svg" alt="" width="53" height="60"></span>
          <span>${C.businessName}</span>
        </a>
        <button class="nav-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="Menu">
          <span></span><span></span><span></span>
        </button>
        <nav id="site-nav" class="site-nav">
          ${NAV.map(
            ([href, label]) =>
              `<a href="${href}"${href === here ? ' aria-current="page"' : ""}>${label}</a>`
          ).join("")}
        </nav>
      </header>`;
    const btn = el.querySelector(".nav-toggle");
    const nav = el.querySelector(".site-nav");
    btn.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      btn.setAttribute("aria-expanded", open);
    });
  }

  function renderFooter() {
    const el = document.getElementById("site-footer");
    if (!el) return;
    el.innerHTML = `
      <footer class="site-footer">
        <div class="footer-grid">
          <div class="footer-brand">
            <span class="brand-badge big"><img src="images/logo.svg" alt="${C.businessName} logo: a woodsman carrying a log. We make it." width="120" height="136"></span>
            <div>
              <h3>${C.businessName}</h3>
              <p>${C.tagline}</p>
              <div class="social">${socialLinks("social-link")}</div>
            </div>
          </div>
          <div>
            <h4>Visit / Call</h4>
            <p>${C.address}<br>
              ${C.phone ? `<a href="tel:${C.phone.replace(/[^\d+]/g, "")}">${C.phone}</a><br>` : ""}
              ${C.email ? `<a href="mailto:${C.email}">${C.email}</a>` : ""}</p>
          </div>
          ${(C.family || []).length ? `<div>
            <h4>Our family of businesses</h4>
            <p class="family">${C.family.map((b) => `<a href="${b.url}" target="_blank" rel="noopener">${b.name}</a><br><span>${b.blurb}</span>`).join("<br>")}</p>
          </div>` : ""}
          <div>
            <h4>Explore</h4>
            <p>${NAV.slice(1).map(([h, l]) => `<a href="${h}">${l}</a>`).join("<br>")}</p>
          </div>
        </div>
        <p class="copyright">© ${new Date().getFullYear()} ${C.businessName}. All rights reserved.</p>
      </footer>`;
  }

  // ---------- CSV ----------
  // RFC-4180-ish parser: quoted fields, escaped quotes, CRLF. Returns array of objects.
  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
        } else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    const nonEmpty = rows.filter((r) => r.some((v) => v.trim() !== ""));
    if (!nonEmpty.length) return [];
    const head = nonEmpty[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
    return nonEmpty.slice(1).map((r) => {
      const o = {};
      head.forEach((h, i) => (o[h] = (r[i] || "").trim()));
      return o;
    });
  }

  async function loadCSV(key) {
    const url = C.data[key];
    const bust = url.startsWith("http") ? (url.includes("?") ? "&" : "?") + "t=" + Date.now() : "";
    const res = await fetch(url + bust, { cache: "no-store" });
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
    return parseCSV(await res.text());
  }

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function debounce(fn, ms = 150) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  // Simple accessible modal shared by inventory/catalog/projects.
  function openModal(html) {
    let m = document.getElementById("modal");
    if (!m) {
      m = document.createElement("div");
      m.id = "modal";
      m.className = "modal";
      m.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">
          <button class="modal-close" aria-label="Close">×</button><div class="modal-body"></div></div>`;
      document.body.appendChild(m);
      m.addEventListener("click", (e) => { if (e.target === m || e.target.classList.contains("modal-close")) closeModal(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
    }
    m.querySelector(".modal-body").innerHTML = html;
    m.classList.add("open");
    document.body.style.overflow = "hidden";
    m.querySelector(".modal-close").focus();
  }
  function closeModal() {
    const m = document.getElementById("modal");
    if (m) m.classList.remove("open");
    document.body.style.overflow = "";
  }

  window.FWWW = { C, parseCSV, loadCSV, esc, debounce, openModal, closeModal, socialLinks };

  renderHeader();
  renderFooter();
})();
