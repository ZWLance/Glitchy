/*
 * Knife Intake page: scan/photo → knives found and measured → matched against
 * the knife log (mates) and the catalog (pattern) → saved to the log.
 *
 * The log lives in this browser's localStorage. It downloads as CSV (with
 * each knife's outline in inches) and imports back, to move it between
 * devices or hand it over for the catalog.
 */
(async function () {
  const { esc, parseCSV, loadCSV } = FWWW;
  const $ = (id) => document.getElementById(id);
  const F = (v) => LumberMath.toFraction(v, 64);
  const KEY = "fwcww-knife-log-v1";
  const MAX_PX = 2400;            // longest side used for tracing (phones shoot ~4000)
  const SAME = 86, CLOSE = 75;    // see ProfileMatch.TIERS

  // ---- Log storage ----------------------------------------------------------
  let log = [];
  try { log = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { log = []; }
  // Matching data (_ef) is rebuilt on load, so it stays out of storage.
  const saveLog = () => localStorage.setItem(KEY, JSON.stringify(log, (k, v) => (k === "_ef" ? undefined : v)));
  const nextId = (prefix, key) => {
    const n = log.reduce((m, k) => Math.max(m, +(String(k[key] || "").split("-")[1] || 0)), 0) + 1;
    return `${prefix}-${String(n).padStart(key === "id" ? 4 : 3, "0")}`;
  };
  const edgeOf = (outline) => ProfileMatch.edgeFingerprint(outline, { knife: true });
  log.forEach((k) => { k._ef = edgeOf(k.outline); });

  // ---- Catalog edges (patterns with a traced profile) ----------------------
  let catalog = [];
  try {
    const rows = (await loadCSV("patterns")).filter((p) => p.pattern_no && p.profile);
    const files = {};
    rows.forEach((p) => (files[p.profile] = files[p.profile] || []).push(p));
    catalog = (await Promise.all(Object.entries(files).map(async ([file, list]) => {
      const o = await Profiles.loadOutline(file);
      if (!o) return null;
      const W = LumberMath.parseDim(list[0].width) || 1, T = LumberMath.parseDim(list[0].thickness) || 1;
      const real = o.outline.map(([x, y]) => [x * W, y * T]);      // real proportions for the tilt allowance
      return { id: file, rows: list, ef: ProfileMatch.edgeFingerprint(real, { orient: false }) };
    }))).filter(Boolean);
  } catch (e) { /* catalog is optional here */ }

  // ---- Drawing helpers ------------------------------------------------------
  function knifeSVG(outline, label) {
    const o = ProfileMatch.orientKnife(outline);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    o.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const pad = Math.max(x1 - x0, y1 - y0) * 0.06;
    const pts = o.map(([x, y]) => `${(x - x0).toFixed(4)},${(y1 - y).toFixed(4)}`).join(" ");
    return `<svg viewBox="${-pad} ${-pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}" role="img" aria-label="${esc(label || "Knife outline")}">
      <polygon points="${pts}" fill="#b8c0c8" stroke="#2b3036" stroke-width="${(x1 - x0) * 0.008}" stroke-linejoin="round"/></svg>`;
  }

  // Two edges (z-scored arrays) drawn over each other.
  function edgeOverlay(a, b, mirrored, flipB) {
    const w = 160, h = 70, pad = 6;
    const B = Array.from(mirrored ? Array.from(b).reverse() : b);
    const all = [...a, ...B], lo = Math.min(...all), hi = Math.max(...all), sp = hi - lo || 1;
    const line = (arr) => arr.map((v, i) => `${(pad + (i / (arr.length - 1)) * (w - 2 * pad)).toFixed(1)},${(h - pad - ((v - lo) / sp) * (h - 2 * pad)).toFixed(1)}`).join(" ");
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Both edges overlaid">
      <polyline points="${line(Array.from(a))}" fill="none" stroke="#b5622e" stroke-width="2"/>
      <polyline points="${line(B)}" fill="none" stroke="#0a1f44" stroke-width="1.6" stroke-dasharray="4 2"/></svg>`;
  }

  // ---- Image in → knives out -----------------------------------------------
  $("matLink").addEventListener("click", (e) => {
    e.preventDefault();
    download("knife-mat.svg", KnifeTrace.matSVG(), "image/svg+xml");
  });
  $("fScan").addEventListener("change", (e) => e.target.files[0] && run(e.target.files[0], "scan"));
  $("fPhoto").addEventListener("change", (e) => e.target.files[0] && run(e.target.files[0], "photo"));

  let current = [];

  async function run(file, kind) {
    status("Reading the picture…");
    const buf = await file.arrayBuffer();
    const fileDpi = KnifeTrace.readDPI(buf);
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) { status("Couldn't open that picture. Use a JPG or PNG (not PDF).", true); return; }
    const k = Math.min(1, MAX_PX / Math.max(bmp.width, bmp.height));
    const cw = Math.round(bmp.width * k), ch = Math.round(bmp.height * k);
    const cv = $("preview"); cv.width = cw; cv.height = ch;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, cw, ch);
    const img = ctx.getImageData(0, 0, cw, ch);

    const chosen = $("dpi").value;
    const dpiFile = chosen === "auto" ? fileDpi : +chosen;
    status("Finding knives…");
    await new Promise((r) => setTimeout(r, 20));          // let the status paint
    const res = KnifeTrace.analyze(img, { dpi: kind === "scan" && dpiFile ? dpiFile * k : null });

    // Preview: outlines and numbers over the picture.
    $("previewWrap").hidden = false;
    ctx.lineWidth = Math.max(2, cw / 500);
    if (res.reference && res.reference.squares) {
      ctx.strokeStyle = "#1d6b3a";
      res.reference.squares.forEach((q) => { ctx.beginPath(); q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke(); });
    } else if (res.reference) {
      ctx.strokeStyle = "#1d6b3a"; ctx.beginPath();
      res.reference.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
    }
    res.knives.forEach((kn, i) => {
      ctx.strokeStyle = "#ff7a1a"; ctx.beginPath();
      kn.outlinePx.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
      const fs = Math.max(18, cw / 40);
      ctx.font = `700 ${fs}px sans-serif`; ctx.fillStyle = "#ff7a1a";
      ctx.fillText(`#${i + 1}`, kn.box[0], Math.max(fs, kn.box[1] - 6));
    });

    const how = !res.scale ? null
      : res.scale.source === "mat" ? "knife mat (tilt corrected)"
      : res.scale.source === "square" ? "1\" square (take these straight down)"
      : `scanner at ${Math.round(res.scale.dpi / k)} dpi`;
    const found = `${res.knives.length} ${res.knives.length === 1 ? "knife" : "knives"}`;
    if (!res.knives.length) status("No knives found. Check the tips: even light, knives apart, nothing touching the edges.", true);
    else if (!res.scale) status(`Found ${found} but can't tell the size. For a scan, pick its resolution above; for a photo, use the knife mat.`, true);
    else status(`Found ${found}. Measured from the ${how}.`);

    current = res.knives.map((kn, i) => ({ ...kn, n: i + 1, scaled: !!res.scale, ef: edgeOf(kn.outline) }));
    renderCards();
  }

  function status(msg, warn) { $("status").textContent = msg; $("status").className = warn ? "warn" : "hint"; }

  // ---- Knife cards ----------------------------------------------------------
  function matchesFor(kn) {
    if (!kn.ef) return { mates: [], pats: [] };
    const mates = ProfileMatch.rankEdges(kn.ef, log.map((k) => ({ id: k.id, ef: k._ef })), { limit: 3, minSimilarity: CLOSE })
      .map((m) => ({ ...m, knife: log.find((k) => k.id === m.id) }))
      // A set is ground to one width: a mate more than 1/16" off is a different knife.
      .filter((m) => Math.abs(m.knife.width - dims(kn).width) <= 1 / 16 || !kn.scaled);
    const inv = ProfileMatch.edgeFingerprint(kn.outline, { knife: true, invert: true });
    const pats = inv ? ProfileMatch.rankEdges(inv, catalog, { limit: 3, minSimilarity: 60 }).map((m) => ({ ...m, item: catalog.find((c) => c.id === m.id), inv })) : [];
    return { mates, pats };
  }

  // Width and height of the blank, and profile depth: from the tallest point
  // of the cutting edge down to its lowest, over the whole width.
  function dims(kn) {
    const o = ProfileMatch.orientKnife(kn.outline);
    const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let lo = Infinity;
    for (let i = 1; i < 200; i++) {
      const x = x0 + (i / 200) * (x1 - x0); let top = -Infinity;
      for (let k = 0; k < o.length; k++) {
        const a = o[k], b = o[(k + 1) % o.length];
        if ((a[0] <= x) !== (b[0] <= x)) top = Math.max(top, a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
      }
      if (top > -Infinity) lo = Math.min(lo, top);
    }
    return { width: x1 - x0, height: y1 - y0, depth: Number.isFinite(lo) ? y1 - lo : 0 };
  }

  const tierCls = (s) => (s >= SAME ? "tier-same" : s >= CLOSE ? "tier-very" : "tier-related");
  const tierWord = (s) => (s >= SAME ? "same" : s >= CLOSE ? "very close" : "related");

  function renderCards() {
    const sets = [...new Set(log.map((k) => k.set))].sort();
    $("knives").innerHTML = current.map((kn) => {
      const d = dims(kn), { mates, pats } = matchesFor(kn);
      const mate = mates[0], pat = pats[0];
      const sugSet = mate && mate.similarity >= SAME ? mate.knife.set : "";
      const sugPat = (mate && mate.similarity >= SAME && mate.knife.pattern) || (pat && pat.similarity >= SAME ? pat.item.rows[0].pattern_no : "");
      const unit = kn.scaled ? (v) => F(v) + '"' : (v) => Math.round(v) + " px";
      return `<article class="kcard${kn.saved ? " saved" : ""}" data-n="${kn.n}">
        <div>
          <div class="knum">Knife #${kn.n}${kn.saved ? ` · saved as ${esc(kn.saved)}` : ""}</div>
          <div class="kdraw">${knifeSVG(kn.outline, "Knife " + kn.n)}</div>
          <div class="kdims">${unit(d.width)} wide · ${unit(d.height)} tall · profile ${unit(d.depth)} deep</div>
          ${kn.touchesEdge ? `<p class="hint" style="color:#8a1c1c">This knife runs off the edge of the picture, so it's cut short.</p>` : ""}
        </div>
        <div>
          <h4 style="margin:0">Mates in the log</h4>
          ${mates.length ? mates.map((m) => `<div class="match">${edgeOverlay(kn.ef.edge, m.knife._ef.edge, m.mirrored)}
              <div><span class="pct ${tierCls(m.similarity)}">${Math.round(m.similarity)}%</span> ${tierWord(m.similarity)}<br>
              ${esc(m.knife.id)} in set <b>${esc(m.knife.set)}</b>${m.knife.pattern ? " · " + esc(m.knife.pattern) : ""} · ${F(m.knife.width)}" wide</div></div>`).join("")
            : `<p class="hint">${log.length ? "No logged knife has this edge." : "The log is empty, so this one starts it."}</p>`}
          <h4 style="margin:12px 0 0">Catalog pattern</h4>
          ${pats.length ? pats.map((m) => `<div class="match">${edgeOverlay(m.inv.edge, m.item.ef.edge, m.mirrored)}
              <div><span class="pct ${tierCls(m.similarity)}">${Math.round(m.similarity)}%</span> ${tierWord(m.similarity)}<br>
              ${m.item.rows.map((r) => esc(r.pattern_no)).join(", ")}</div></div>`).join("")
            : `<p class="hint">${catalog.length ? "Not close to any traced pattern in the catalog. It may be a new one." : "The catalog has no traced profiles to compare with yet."}</p>`}
          ${kn.saved ? "" : `<form class="kform" data-n="${kn.n}">
            <div class="field"><label>Set</label><select name="set">
              <option value="__new">New set</option>
              ${sets.map((s) => `<option ${s === sugSet ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select></div>
            <div class="field"><label>Pattern #</label><input name="pattern" value="${esc(sugPat)}" placeholder="e.g. L-WM163"></div>
            <div class="field"><label>Mark stamped on it</label><input name="mark" placeholder="if any"></div>
            <div class="field"><label>Head</label><select name="head"><option value="">Don't know</option><option>Top</option><option>Bottom</option><option>Left side</option><option>Right side</option></select></div>
            <div class="field full"><label>Notes</label><input name="notes" placeholder="chipped, needs grinding, …"></div>
            <div class="full row-actions"><button class="btn" type="submit" ${kn.scaled ? "" : "disabled title=\"Needs a size first\""}>Save to log</button></div>
          </form>`}
        </div>
      </article>`;
    }).join("");
  }

  $("knives").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target, kn = current.find((k) => k.n === +f.dataset.n);
    if (!kn || !kn.scaled) return;
    const v = Object.fromEntries(new FormData(f));
    const d = dims(kn);
    const set = v.set === "__new" ? nextId("S", "set") : v.set;
    const rec = {
      id: nextId("K", "id"), set, pattern: v.pattern.trim(), mark: v.mark.trim(), head: v.head, notes: v.notes.trim(),
      width: +d.width.toFixed(4), height: +d.height.toFixed(4), depth: +d.depth.toFixed(4),
      logged: new Date().toISOString().slice(0, 10),
      outline: kn.outline.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]),
    };
    // Everyone in a set shares its pattern number.
    if (rec.pattern) log.forEach((k) => { if (k.set === set && !k.pattern) k.pattern = rec.pattern; });
    rec._ef = edgeOf(rec.outline);
    log.push(rec); saveLog();
    kn.saved = rec.id;
    renderCards(); renderLog();
  });

  // ---- Log view -------------------------------------------------------------
  function renderLog() {
    const sets = {};
    log.forEach((k) => (sets[k.set] = sets[k.set] || []).push(k));
    const names = Object.keys(sets).sort();
    const singles = names.filter((s) => sets[s].length === 1).length;
    const named = names.filter((s) => sets[s].some((k) => k.pattern)).length;
    $("logStats").innerHTML = [
      [log.length, "knives logged"], [names.length, "sets"], [singles, "knives with no mate yet"], [named, "sets with a pattern number"],
    ].map(([n, l]) => `<div><b>${n}</b>${l}</div>`).join("");
    $("log").innerHTML = names.length ? names.map((s) => {
      const ks = sets[s], pat = ks.find((k) => k.pattern);
      return `<div class="log-set"><h4>${esc(s)} · ${pat ? esc(pat.pattern) : "pattern not known"} · ${ks.length} ${ks.length === 1 ? "knife" : "knives"}
          ${ks.length === 1 ? ` <span class="single">(no mate yet)</span>` : ""}</h4>
        <div class="log-knives">${ks.map((k) => `<div class="log-knife">${knifeSVG(k.outline, k.id)}
          <b>${esc(k.id)}</b> ${F(k.width)}" × ${F(k.height)}"${k.mark ? `<br>Mark: ${esc(k.mark)}` : ""}${k.head ? `<br>${esc(k.head)}` : ""}${k.notes ? `<br>${esc(k.notes)}` : ""}
          <br><button type="button" class="chip" data-del="${esc(k.id)}">Remove</button></div>`).join("")}</div></div>`;
    }).join("") : `<p class="hint">Nothing logged yet.</p>`;
  }
  $("log").addEventListener("click", (e) => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    if (!confirm(`Remove ${b.dataset.del} from the log?`)) return;
    log = log.filter((k) => k.id !== b.dataset.del); saveLog(); renderLog(); renderCards();
  });

  // ---- CSV in / out -----------------------------------------------------------
  const COLS = ["knife_id", "set_id", "pattern_no", "mark", "head", "width_in", "height_in", "profile_depth_in", "notes", "logged", "outline_in"];
  const q = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  $("exportCsv").addEventListener("click", () => {
    const rows = log.map((k) => [k.id, k.set, k.pattern, k.mark, k.head, k.width, k.height, k.depth, k.notes, k.logged, k.outline.map((p) => p.join(",")).join(" ")].map(q).join(","));
    download(`knife-log-${new Date().toISOString().slice(0, 10)}.csv`, [COLS.join(","), ...rows].join("\n") + "\n", "text/csv");
  });
  $("importLog").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const rows = parseCSV(await f.text());
    let added = 0;
    rows.forEach((r) => {
      if (!r.knife_id || log.some((k) => k.id === r.knife_id)) return;
      const nums = (r.outline_in || "").split(/[\s,]+/).map(Number);
      const outline = []; for (let i = 0; i + 1 < nums.length; i += 2) outline.push([nums[i], nums[i + 1]]);
      if (outline.length < 3) return;
      const k = { id: r.knife_id, set: r.set_id, pattern: r.pattern_no, mark: r.mark, head: r.head, notes: r.notes, logged: r.logged,
        width: +r.width_in, height: +r.height_in, depth: +r.profile_depth_in, outline };
      k._ef = edgeOf(outline); log.push(k); added++;
    });
    saveLog(); renderLog(); renderCards();
    alert(`Imported ${added} ${added === 1 ? "knife" : "knives"}. Knives already in the log were skipped.`);
    e.target.value = "";
  });
  $("clearLog").addEventListener("click", () => {
    if (!log.length || !confirm(`Delete all ${log.length} knives from this device's log? Download it first if you need it.`)) return;
    log = []; saveLog(); renderLog(); renderCards();
  });

  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  renderLog();
})();
