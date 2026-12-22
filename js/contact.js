/* Contact page: info, hours, social, optional Facebook feed, and the form. */
(function () {
  const { C, esc, socialLinks } = FWWW;
  const $ = (id) => document.getElementById(id);

  $("contactInfo").innerHTML = [
    esc(C.address),
    C.phone && `<a href="tel:${C.phone.replace(/[^\d+]/g, "")}">${esc(C.phone)}</a>`,
    C.email && `<a href="mailto:${esc(C.email)}">${esc(C.email)}</a>`,
  ].filter(Boolean).join("<br>");
  $("hours").innerHTML = (C.hours || []).map(([d, h]) => `<tr><th>${esc(d)}</th><td>${esc(h)}</td></tr>`).join("");
  $("contactSocial").innerHTML = socialLinks("social-link") || '<span class="hint">Social links coming soon.</span>';

  // Facebook Page Plugin — only once a real page URL is configured.
  const fb = C.social && C.social.facebook;
  if (C.showFacebookFeed && fb && !/facebook\.com\/?$/.test(fb)) {
    $("fbFeed").innerHTML = `<iframe title="Fort White Custom Wood Works on Facebook" height="500" loading="lazy"
      src="https://www.facebook.com/plugins/page.php?href=${encodeURIComponent(fb)}&tabs=timeline&width=500&height=500&small_header=true&adapt_container_width=true&hide_cover=false"
      allow="encrypted-media"></iframe>`;
  }

  // Prefill from links like contact.html?pattern=CR-210&subject=Moulder%20run
  const qs = new URLSearchParams(location.search);
  if (qs.get("pattern")) $("pattern").value = qs.get("pattern");
  if (qs.get("subject")) {
    const opt = [...$("subject").options].find((o) => o.text.toLowerCase().includes(qs.get("subject").toLowerCase()));
    if (opt) $("subject").value = opt.text;
  } else if (qs.get("pattern")) $("subject").selectedIndex = 0;
  if (qs.get("message")) $("message").value = qs.get("message");

  const form = $("contactForm"), status = $("formStatus");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(form));
    if (C.formEndpoint) {
      status.textContent = "Sending…";
      try {
        const r = await fetch(C.formEndpoint, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(data) });
        if (!r.ok) throw new Error(r.status);
        form.reset();
        status.textContent = "Thanks! We got your message and will be in touch soon.";
      } catch {
        status.innerHTML = `Something went wrong sending that. Please call <a href="tel:${C.phone.replace(/[^\d+]/g, "")}">${esc(C.phone)}</a> or email us directly.`;
      }
    } else {
      // No form service configured: hand off to the visitor's email app.
      const body = `Name: ${data.name}\nPhone: ${data.phone}\nEmail: ${data.email}\nPattern/Item: ${data.pattern}\n\n${data.message}`;
      location.href = `mailto:${C.email}?subject=${encodeURIComponent(data.subject)}&body=${encodeURIComponent(body)}`;
      status.textContent = "Opening your email app…";
    }
  });
})();
