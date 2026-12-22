/*
 * Draws an approximate cross-section for a moulding pattern from its category
 * and real thickness/width, so all 2,300 patterns get a drawing even before
 * anyone photographs or scans them. A pattern with an `image` column uses
 * that instead.
 *
 * Geometry is in inches: x runs across the width (0 → W), y is height above
 * the flat back (0 → T). The SVG is drawn face-up, true to scale.
 *
 * A pattern with a `profile` column (an SVG file in /profiles holding the
 * traced outline as a <polygon> or <path>) is drawn from that outline
 * instead, scaled to whatever size is asked for. The same outline feeds the
 * similar-pattern check (js/profile-match.js).
 */
(function () {
  const P = (pts) => pts.map((p, i) => (typeof p === "string" ? p : (i ? "L" : "M") + p[0].toFixed(3) + " " + p[1].toFixed(3))).join(" ");

  // Each returns an SVG path string in inch coordinates (y up; flipped later).
  const SHAPES = {
    crown(W, T) {
      return `M0 0 L${W * .12} 0 L0 ${T * .3} L0 ${T * .42}
        C${W * .18} ${T * .42} ${W * .22} ${T * .98} ${W * .45} ${T * .95}
        C${W * .62} ${T * .93} ${W * .6} ${T * .55} ${W * .78} ${T * .62}
        L${W * .82} ${T} L${W} ${T} L${W} ${T * .3} L${W * .88} 0 Z`;
    },
    base(W, T) {
      return `M0 0 L0 ${T} L${W * .78} ${T}
        C${W * .86} ${T} ${W * .84} ${T * .55} ${W * .92} ${T * .55}
        C${W * .97} ${T * .55} ${W} ${T * .45} ${W} ${T * .35} L${W} 0 Z`;
    },
    casing(W, T) {
      return `M0 0 L0 ${T * .55} L${W * .12} ${T * .55} L${W * .12} ${T * .68}
        L${W * .42} ${T * .72} L${W * .45} ${T * .86}
        C${W * .6} ${T * .86} ${W * .7} ${T} ${W * .85} ${T}
        C${W * .97} ${T} ${W} ${T * .8} ${W} ${T * .55} L${W} 0 Z`;
    },
    chair(W, T) {
      return `M0 0 L0 ${T * .4} C${W * .15} ${T * .4} ${W * .15} ${T * .8} ${W * .3} ${T * .8}
        C${W * .4} ${T} ${W * .6} ${T} ${W * .7} ${T * .8}
        C${W * .85} ${T * .8} ${W * .85} ${T * .4} ${W} ${T * .4} L${W} 0 Z`;
    },
    tg(W, T, beads = 0, vjoint = true) {
      const tg = Math.min(0.3, W * 0.08), tt = T * 0.34, y1 = (T - tt) / 2, y2 = y1 + tt;
      const c = vjoint ? Math.min(0.08, T * .12) : 0;
      const body = W - tg;
      let face = "";
      // beads: small half-round grooves on the face
      for (let i = 1; i <= beads; i++) {
        const x = body * i / (beads + 1), r = Math.min(.09, T * .18);
        face += ` L${x - r} ${T} A${r} ${r} 0 0 0 ${x + r} ${T}`;
      }
      return `M0 0 L0 ${y1} L${tg * .9} ${y1} L${tg * .9} ${y2} L0 ${y2} L0 ${T - c} L${c} ${T}
        ${face} L${body - c} ${T} L${body} ${T - c} L${body} ${y2} L${W} ${y2 - tt * .1} L${W} ${y1 + tt * .1} L${body} ${y1} L${body} 0 Z`;
    },
    shiplap(W, T, cove = false) {
      const r = Math.min(0.375, W * .08), h = T / 2;
      const top = cove
        ? `L${r} ${h} C${r} ${T * .95} ${r * 2} ${T} ${r * 3} ${T}`
        : `L${r} ${h} L${r} ${T}`;
      return `M0 0 L0 ${h} ${top} L${W} ${T} L${W} ${h} L${W - r} ${h} L${W - r} 0 Z`;
    },
    // Rough-sawn face: a deterministic wobble along the top stands in for saw marks.
    rough(W, T, skip = false) {
      const n = Math.max(24, Math.round(W * 6)), pts = [];
      for (let i = 0; i <= n; i++) {
        const x = W * i / n;
        const wob = Math.sin(i * 2.7) * .5 + Math.sin(i * 1.3 + 1) * .35 + Math.sin(i * 5.1) * .15;
        const amp = skip && Math.sin(i * .45) > 0 ? 0 : T * .045;
        pts.push(`L${x.toFixed(3)} ${(T - amp + wob * amp).toFixed(3)}`);
      }
      return `M0 0 L0 ${T * .95} ${pts.join(" ")} L${W} 0 Z`;
    },
    flat(W, T) {
      const e = Math.min(.06, T * .12);
      return `M0 0 L0 ${T - e} L${e} ${T} L${W - e} ${T} L${W} ${T - e} L${W} 0 Z`;
    },
    bevel(W, T) { return `M0 0 L0 ${T * .3} L${W} ${T} L${W} 0 Z`; },
    log(W, T) {
      const t = T * .55;
      return `M0 0 L0 ${t} C${W * .05} ${T * 1.05} ${W * .95} ${T * 1.05} ${W} ${t} L${W} ${T * .35} L${W * .92} ${T * .35} L${W * .92} 0 Z`;
    },
    quarter(W, T) { return `M0 0 L0 ${T} A${W} ${T} 0 0 0 ${W} 0 Z`; },
    cove(W, T) { const r = Math.min(W, T) * .8; return `M0 0 L0 ${T} L${W - r} ${T} A${r} ${r} 0 0 1 ${W} ${T - r} L${W} 0 Z`; },
    stop(W, T) {
      return `M0 0 L0 ${T} L${W * .55} ${T} C${W * .8} ${T} ${W * .78} ${T * .45} ${W} ${T * .4} L${W} 0 Z`;
    },
    handrail(W, T) {
      const p = W * .3;
      return `M0 ${T * .15} C0 ${T * .7} ${W * .1} ${T} ${W / 2} ${T} C${W * .9} ${T} ${W} ${T * .7} ${W} ${T * .15}
        L${W * .85} 0 L${W / 2 + p / 2} 0 L${W / 2 + p / 2} ${T * .12} L${W / 2 - p / 2} ${T * .12} L${W / 2 - p / 2} 0 L${W * .15} 0 Z`;
    },
    panel(W, T) {
      return `M0 0 L0 ${T} L${W * .6} ${T} C${W * .7} ${T} ${W * .7} ${T * .7} ${W * .8} ${T * .7}
        L${W} ${T * .7} L${W} ${T * .62} L${W * .86} ${T * .62} L${W * .86} ${T * .38} L${W} ${T * .38} L${W} 0 Z`;
    },
  };

  function shapeFor(p, W, T) {
    const cat = (p.category || "").toLowerCase(), name = (p.name || "").toLowerCase();
    if (cat.includes("barn")) {
      if (/shiplap/.test(name)) return SHAPES.shiplap(W, T);
      if (/tongue|t&g/.test(name)) return SHAPES.tg(W, T, 0, false);
      return SHAPES.rough(W, T, /skip/.test(name));
    }
    if (cat.includes("crown")) return SHAPES.crown(W, T);
    if (cat.includes("base")) return SHAPES.base(W, T);
    if (cat.includes("casing")) return SHAPES.casing(W, T);
    if (cat.includes("chair")) return SHAPES.chair(W, T);
    if (cat.includes("bead")) return SHAPES.tg(W, T, name.match(/two|double/) ? 2 : 1, false);
    if (cat.includes("shiplap")) return SHAPES.shiplap(W, T, /cove|dutch/.test(name));
    if (cat.includes("tongue")) return SHAPES.tg(W, T, 0, !/flush|floor/.test(name));
    if (cat.includes("siding")) {
      if (/log/.test(name)) return SHAPES.log(W, T);
      if (/drop/.test(name)) return SHAPES.shiplap(W, T, true);
      return SHAPES.bevel(W, T);
    }
    if (cat.includes("quarter") || cat.includes("cove")) return /cove/.test(name) ? SHAPES.cove(W, T) : SHAPES.quarter(W, T);
    if (cat.includes("stop")) return SHAPES.stop(W, T);
    if (cat.includes("handrail")) return SHAPES.handrail(W, T);
    if (cat.includes("panel")) return SHAPES.panel(W, T);
    return SHAPES.flat(W, T);
  }

  /**
   * Taper (rake) a profile: full thickness T at x = 0, tapering linearly to
   * topT at x = W, with the back staying flat. Every height is scaled by
   * f(x) = 1 − (1 − topT/T)·x/W. Line and curve points map exactly; arcs
   * (beads, coves) keep their radius and just move their endpoints, which is
   * close enough for a drawing.
   */
  function taperPath(d, W, T, topT) {
    const k = 1 - topT / T;
    const f = (x, y) => [x, y * (1 - k * x / W)];
    const toks = d.match(/[MLCAZ]|-?\d*\.?\d+(?:e-?\d+)?/gi);
    let out = [], cmd = "", nums = [];
    const flush = () => {
      if (!cmd) return;
      if (cmd === "Z") { out.push("Z"); return; }
      if (cmd === "A") {
        for (let i = 0; i + 7 <= nums.length; i += 7) {
          const [rx, ry, rot, la, sw, x, y] = nums.slice(i, i + 7);
          const [nx, ny] = f(x, y);
          out.push(`A${rx} ${ry} ${rot} ${la} ${sw} ${nx.toFixed(4)} ${ny.toFixed(4)}`);
        }
        return;
      }
      const pts = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push(f(nums[i], nums[i + 1]).map((v) => v.toFixed(4)).join(" "));
      out.push(cmd + pts.join(" "));
    };
    toks.forEach((t) => {
      if (/^[A-Z]$/i.test(t)) { flush(); cmd = t.toUpperCase(); nums = []; }
      else nums.push(+t);
    });
    flush();
    return out.join(" ");
  }

  /**
   * profileSVG(pattern, { dims: bool, topT: inches }) → SVG markup string.
   * pattern: { category, name, thickness, width } (dimension strings ok).
   * topT: optional thinner thickness at the top edge for a raked/tapered face.
   */
  function profileSVG(p, opts = {}) {
    const W = LumberMath.parseDim(p.width) || 3, T = LumberMath.parseDim(p.thickness) || 0.75;
    const topT = opts.topT > 0 && opts.topT < T ? opts.topT : null;
    const pad = Math.max(W, T) * (opts.dims ? 0.16 : 0.08);
    const vbW = W + pad * 2, vbH = Math.max(T + pad * 2, W * 0.32);
    const id = "g" + Math.random().toString(36).slice(2, 8);
    let d = opts.outline ? outlinePath(opts.outline, W, T) : shapeFor(p, W, T);
    if (topT) d = taperPath(d, W, T, topT);
    const fs = Math.max(W, T) * 0.055;
    const F = LumberMath.toFraction;
    // Dimension callouts in normal SVG coords (back of board at y=0, face at y=-T).
    const sw = fs * 0.08, dy = pad * 0.45, dx = W + pad * 0.3, lx = -pad * 0.3;
    const vdim = (x, h, label, anchor) => `
      <line x1="${x}" y1="0" x2="${x}" y2="${-h}"/><line x1="${x - fs * .3}" y1="0" x2="${x + fs * .3}" y2="0"/><line x1="${x - fs * .3}" y1="${-h}" x2="${x + fs * .3}" y2="${-h}"/>
      <text stroke="none" x="${anchor === "end" ? x - fs * .45 : x + fs * .45}" y="${-h / 2 + fs * .35}" text-anchor="${anchor}">${label}</text>`;
    const dims = opts.dims
      ? `<g font-family="Source Sans 3, sans-serif" font-size="${fs}" fill="#5a3822" stroke="#b5622e" stroke-width="${sw}">
           <line x1="0" y1="${dy}" x2="${W}" y2="${dy}"/><line x1="0" y1="${dy - fs * .3}" x2="0" y2="${dy + fs * .3}"/><line x1="${W}" y1="${dy - fs * .3}" x2="${W}" y2="${dy + fs * .3}"/>
           <text stroke="none" x="${W / 2}" y="${dy + fs * 1.15}" text-anchor="middle">${F(W)}"</text>
           ${topT ? vdim(lx, T, F(T) + '"', "end") + vdim(dx, topT, F(topT) + '"', "start") : vdim(dx, T, F(T) + '"', "start")}
         </g>` : "";
    const leftPad = opts.dims && topT ? pad * 1.6 : pad;
    const vbX = -leftPad, vbY = -T - (opts.dims ? pad * 0.6 : (vbH - T) / 2);
    const vbW2 = opts.dims ? W + pad * 1.6 + leftPad : vbW, vbH2 = opts.dims ? T + pad * 2.2 : vbH;
    return `<svg viewBox="${vbX} ${vbY} ${vbW2} ${vbH2}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Profile drawing of ${p.name}">
      <defs><pattern id="${id}" width="${W / 6}" height="${T}" patternUnits="userSpaceOnUse" patternTransform="rotate(2)">
        <rect width="${W / 6}" height="${T}" fill="#e0b47c"/><rect width="${W / 40}" height="${T}" x="${W / 14}" fill="#c9965a"/></pattern></defs>
      <g transform="scale(1,-1)">
        <path d="${d}" fill="url(#${id})" stroke="#3b2416" stroke-width="${Math.max(W, T) * 0.012}" stroke-linejoin="round"/>
      </g>
      ${dims}
    </svg>`;
  }

  // ---- Traced outlines ------------------------------------------------

  /** Points [[x, y], …] (y up) from SVG markup or a plain "x,y x,y …" list. */
  function parseOutline(text) {
    text = String(text || "").trim();
    let pts = [];
    if (!text.startsWith("<")) {
      const nums = text.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([+nums[i], -nums[i + 1]]);
      return pts.length >= 3 ? pts : null;
    }
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const poly = doc.querySelector("polygon, polyline");
    const path = doc.querySelector("path");
    if (poly) {
      const nums = (poly.getAttribute("points") || "").match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([+nums[i], -nums[i + 1]]);
    } else if (path) {
      // Sample the path in a live (hidden) SVG so curves and arcs follow exactly.
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
      const el = document.createElementNS(ns, "path");
      el.setAttribute("d", path.getAttribute("d"));
      svg.appendChild(el); document.body.appendChild(svg);
      const L = el.getTotalLength(), N = 400;
      for (let i = 0; i < N; i++) { const q = el.getPointAtLength((i / N) * L); pts.push([q.x, -q.y]); }
      svg.remove();
    }
    return pts.length >= 3 ? pts : null;
  }

  /** Lay back-down and scale into a unit box (0–1 across, 0–1 up). */
  function normalizeOutline(pts) {
    const o = ProfileMatch.orient(pts);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    o.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    return o.map(([x, y]) => [(x - x0) / (x1 - x0), (y - y0) / (y1 - y0)]);
  }

  const cache = {};
  /** Load /profiles/*.svg once → { outline (unit box), fp } or null. */
  function loadOutline(url) {
    if (!cache[url]) {
      cache[url] = fetch(url).then((r) => (r.ok ? r.text() : null)).then((t) => {
        const pts = t && parseOutline(t);
        if (!pts) return null;
        const outline = normalizeOutline(pts);
        return { outline, fp: ProfileMatch.fingerprint(outline, { orient: false }) };
      }).catch(() => null);
    }
    return cache[url];
  }

  function outlinePath(unit, W, T) {
    return unit.map(([x, y], i) => (i ? "L" : "M") + (x * W).toFixed(4) + " " + (y * T).toFixed(4)).join(" ") + " Z";
  }

  /** Two unit outlines on top of each other, for comparing by eye. */
  function overlaySVG(a, b, mirrorB) {
    const w = 160, h = 90, pad = 6;
    const pts = (u, flip) => u.map(([x, y]) => `${(pad + (flip ? 1 - x : x) * (w - 2 * pad)).toFixed(1)},${(h - pad - y * (h - 2 * pad)).toFixed(1)}`).join(" ");
    return `<svg class="overlay" viewBox="0 0 ${w} ${h}" role="img" aria-label="Both profiles overlaid">
      <polygon points="${pts(a)}" fill="#b5622e33" stroke="#b5622e" stroke-width="1.4" stroke-linejoin="round"/>
      <polygon points="${pts(b, mirrorB)}" fill="none" stroke="#0a1f44" stroke-width="1.4" stroke-dasharray="4 2" stroke-linejoin="round"/>
    </svg>`;
  }

  window.Profiles = { profileSVG, parseOutline, normalizeOutline, loadOutline, overlaySVG };
})();
