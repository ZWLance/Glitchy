/*
 * Fort White Custom Wood Works — site configuration
 * ------------------------------------------------------------
 * This is the ONE file to edit for business info, social links,
 * and where the inventory / catalog / project data comes from.
 * Anything left as "" is simply hidden on the site.
 */
window.FWWW_CONFIG = {
  businessName: "Fort White Custom Wood Works",
  tagline: "Rough-sawn, milled, and built by hand in North Florida",

  // ---- Contact details (shown in footer + Contact page) ----
  phone: "(352) 317-5381",
  email: "orders@fwcww.com",
  address: "US Highway 27 N, Fort White, FL 32038",
  hours: [
    ["Mon – Sat", "9:30 am – 5:30 pm"],
    ["Sunday", "Closed"],
  ],

  // ---- Family of businesses (footer + home page). Empty list = hidden. ----
  family: [
    { name: "Tom's Cypress", url: "https://tomscypress.com", blurb: "Tables, furniture and cabinetry" },
    { name: "Lumber By Lance", url: "https://lumberbylance.com", blurb: "Sawmilling, Lucas Mill slabs and kiln drying" },
  ],

  // ---- Social media: paste full URLs. Empty = icon hidden. ----
  social: {
    facebook: "https://www.facebook.com/",   // TODO: your page URL
    instagram: "",
    youtube: "",
    tiktok: "",
    pinterest: "",
  },

  // Show the Facebook page feed on the Contact page (uses social.facebook).
  showFacebookFeed: true,

  // ---- Contact form ----
  // Leave "" to have the form open the visitor's email app (mailto).
  // For real form delivery, create a free endpoint at https://formspree.io
  // and paste it here, e.g. "https://formspree.io/f/abcdwxyz".
  formEndpoint: "",

  // ---- Data sources ----
  // Each can be a local CSV in /data or a Google Sheet "Publish to web" CSV link.
  // A Google Sheet link means you edit the sheet (phone, tablet, PC) and the
  // site updates on the next page load — no code, no uploads. See README.
  data: {
    inventory: "data/inventory.csv",
    patterns: "data/patterns.csv",
    projects: "data/projects.csv",
  },
};
