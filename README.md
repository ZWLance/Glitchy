# Fort White Custom Wood Works — website

Plain HTML/CSS/JavaScript with no build step and no server code. It can be hosted free on GitHub Pages, Netlify or Cloudflare Pages.

| Page | File | Content comes from |
|---|---|---|
| Home (scrolling title over cabin) | `index.html` | `images/cabin.jpg` (falls back to `images/cabin-illustration.svg`) |
| Current Inventory | `inventory.html` | `data/inventory.csv` **or a Google Sheet** |
| Projects (current + past) | `projects.html` | `data/projects.csv` |
| The Moulder | `moulder.html` | text in the page |
| Pattern Catalog (2,300+) | `catalog.html` | `data/patterns.csv` |
| Lumber Calculator | `calculator.html` | `js/lumber-math.js` |
| Contact | `contact.html` | `js/config.js` |
| Pattern Check (shop tool, not in the menu) | `pattern-check.html` | `data/patterns.csv` + `profiles/*.svg` |
| Knife Intake (shop tool, not in the menu) | `knife-intake.html` | scans / phone photos; log saved on the device |

**Business info, phone, email, hours, social links and data sources all live in `js/config.js`.** Edit that file first.

## Preview locally

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```
(Opening the HTML files directly from disk won't load the CSV data; browsers block that.)

## Updating inventory the easy way (Google Sheets)

1. Make a Google Sheet with this header row (copy it from `data/inventory.csv`):
   `id, item, category, species, dimensions, quantity, unit, price, price_unit, status, image, notes`
2. **File → Share → Publish to web** → choose the sheet → **Comma-separated values (.csv)** → Publish. Copy the link.
3. In `js/config.js`, set `data.inventory` to that link.

From then on, editing the sheet from a phone, tablet or PC updates the website within a few minutes. Google caches published sheets briefly. You never touch code.

- **status**: `Available`, `Low`, `Sold Out`, `On Order`. These drive the colored badge. Sold-out items hide unless the visitor picks "Everything."
- **quantity** `0` also counts as out of stock (unless the status is On Order).
- **price** blank shows "Call for price."
- **image**: a full image URL, or a path such as `images/inventory/pecan-slab.jpg`.

Projects and patterns work the same way. Point `data.projects` or `data.patterns` at a published sheet if you prefer.

## Loading the full pattern catalog

`data/patterns.csv` currently holds **50 patterns**: 36 placeholders to show the layout, plus 14 real ones (L-WM163, 164, 166, the six L-WM4048 crown sizes and the five L-WM70 crown sizes) with traced profiles. To load all 2,300, fill in a spreadsheet with these columns and save or publish it as CSV:

`pattern_no, name, category, style, thickness, width, description, image, profile`

- Thickness and width accept `11/16`, `4-5/8` or decimals.
- Categories are free text, and filter chips are built from whatever's in the sheet. The profile drawing is chosen from keywords in the category (Crown, Base, Casing, Chair Rail, Beadboard, Barn Board, Shiplap, Tongue & Groove, Siding, Quarter Round & Cove, Stop, Handrail, Paneling) plus a few name hints (`cove`, `dutch`, `log`, `drop`, `flush`, `double`, `skip`, and `shiplap` / `tongue` within Barn Board).
- Put a scan or photo of the real profile in `image` and it replaces the generated drawing.
- Put a **traced outline** in `profile` (a path like `profiles/wm-163.svg`) and the pattern is drawn from it, to scale at any custom size, and joins the similar-pattern check below. Several sizes of one pattern point at the same file.

### Traced profiles and the duplicate check

A profile file is a plain SVG holding one `<polygon>`, `<polyline>` or `<path>` around the cross-section: exported from CAD, traced over a scan, or drawn by hand. Orientation and scale don't matter. The longest straight edge is taken as the back and laid flat, and thickness and width are scaled out, since any pattern can be run at any size.

Each profile is reduced to a fingerprint: the face height at 96 points across, the back at 96, and each edge at 32. Every pair is compared, mirror images included, since a reversed profile is the same knife. (`js/profile-match.js`, tests in `tests/profile-match.test.js`.)

| Score | Means | Tuned on the shop's own profiles |
|---|---|---|
| 86% and up | **Same profile**: probably already in the catalog | Same pattern traced twice to ±1/64″ scores 88–93% |
| 75–86% | **Very similar**: compare the overlay by eye | A sloppy ±1/32″ re-trace lands here |
| 60–75% | **Related**: different profile, same family | WM-163 vs WM-164 base caps: 74% |

- **In the catalog**, each pattern's detail view lists its other sizes and its closest profiles.
- **`pattern-check.html`** (not in the menu, and hidden from search engines) compares every traced profile against every other and lists possible duplicates. It also takes a new pattern's SVG or pasted points and says whether it's already in the catalog. All 2,300 patterns (2.6 million pairs) take about a second.
- Patterns without a `profile` aren't compared. Their drawings are generic placeholders by category, and every crown would match every other crown.

The catalog searches, filters and pages through thousands of rows in the browser without trouble.

## Knife intake (`knife-intake.html`)

For sorting the knife pile: scan or photograph knives and each one is traced, measured, matched to its mates already logged, and matched to a catalog pattern.

- **Scanner (best):** lid closed, 300 or 600 dpi, JPG or PNG. The resolution is read from the file (or pick it). Several knives per scan, about 1/2" apart. Wipe off oil first.
- **Phone:** print the **knife mat** (link on the page; letter size, a black square in each corner) at 100%. Lay the knives inside the squares and shoot with even, shadow-free light. The four squares correct the scale *and* the camera tilt. A single loose 1" square also works, for shots taken straight down.
- **Matching:** a knife's cutting edge is the moulding face upside down, so knives are compared to the catalog by edge shape. Knives are compared to each other by edge (and width within 1/16"), so regrinding, which shortens the blank but keeps the edge, doesn't hide a mate.
- **The log** is kept in that browser (phone or computer). It's grouped by set, with single knives flagged as "no mate yet". **Download log (CSV)** includes every knife's outline in inches, which can be turned into catalog profiles. **Import** moves a log between devices.

Tested on simulated scans and photos of knives ground to the shop's real profiles (`tests/knife-trace.test.js`):

| Test | Result |
|---|---|
| Scanner, 300 dpi | Width within 0.002" |
| Knife mat photo, strong tilt and uneven light | Widths within 0.002" |
| Match to catalog pattern and to mates | 96–99% |

Sharp tips can read up to about 1/64"–1/32" short. Real photos still need a try-out to tune the lighting advice.

## Projects

`data/projects.csv`: `title, status, year, category, location, description, images`
`status` = `Current` or `Completed`. Separate multiple images with `|`, e.g. `images/projects/cabin1.jpg|images/projects/cabin2.jpg`. The first image is the cover.

## Contact form

With `formEndpoint` blank, the form opens the visitor's email app. For true web-form delivery, create a free form at formspree.io and paste its endpoint into `config.js`.

The Facebook page feed on the Contact page appears automatically once `social.facebook` is your real page URL.

## Lumber calculator

All math is in `js/lumber-math.js`: pure functions with every shop allowance in `DEFAULTS`. Tests:

```bash
node tests/lumber-math.test.js
```

Three modes:
Shop cleanup rule for rough stock: **1/8" off each face** (so 4/4 finishes at 3/4") and **1/4" off each edge** (a 4" rough board finishes at 3-1/2"). Stock that's already flat can go as low as 1/32"; both values are editable on the page.

1. **Cut list**: finished parts become rough BF. Rough thickness is the thinnest quarter stock that still cleans up, plus edge and length allowances and a waste %.
2. **Moulding run**: finished profile × linear feet. The blank is finished width plus moulder cleanup plus rip kerf, and setup footage and waste are added on top.
3. **Wall / ceiling**: square feet ÷ exposed face gives linear feet, then the same moulder math.

Visitors can adjust allowances under "Shop allowances (advanced)." The defaults are starting points, to be calibrated to the shop's real numbers.

## Deploy (GitHub Pages)

Repo **Settings → Pages → Deploy from branch** → pick the branch and `/ (root)`. A `.nojekyll` file is included.

## Logo and tab icon

- `images/logo.svg`: the full logo (woodsman, moon, "We make it."), taken from fwcww.com and rebuilt as a clean single-path SVG. It's black line art, so the header and footer show it on a cream badge.
- `icons/favicon.svg` and the PNG/ICO sizes: a simplified mark made from the logo (solid woodsman-and-log silhouette in front of a gold moon), because the line art turns to mush at 16 px. `apple-touch-icon.png` has square corners because iOS rounds them itself.
- To change the logo, replace `images/logo.svg`. The tab icons need regenerating separately (ask Claude, or drop in new PNGs with the same names).

## Facebook Page kit

`social/facebook/` has a profile picture, a cover photo and `SETUP.md` with step-by-step instructions and all the page text ready to paste. Once the Page exists, put its URL in `social.facebook` in `js/config.js`.
