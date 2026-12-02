# Chamber profile capture (enrichment from the profile page)

## Objective
Read the published data of a Chamber of Commerce business profile from the profile
page itself (the tab the extension already opens) and pre-fill the review form, so a
record can be reinforced with the directory's own data instead of copy-paste.

## Problem
The review page only had the URL of the matched profile. Category, phone, email,
website and description had to be typed by hand, and everything else the profile
publishes (address, hours, rating, review count, services, related categories,
payment methods, employee count) was lost.

## Why
Reinforcing the Google Maps record with publisher-confirmed data is the point of the
Chamber step; manual transcription is slow and error-prone.

## Scope
- Background: inject a profile extractor into a Chamber profile tab, publish the
  result to the review page.
- Review page: auto-capture after "Usar esta URL", plus a manual "Capturar ficha"
  button; pre-fill the form, show detected details and conflicts.
- Storage/export: persist the extra fields and expose them as CSV/XLSX columns.
- No new permissions, no background scraping of unrelated pages.

## Constraints
- Must reuse the cleared Chrome session (Cloudflare): extraction runs inside the
  profile tab via `chrome.scripting.executeScript`.
- Extraction must be resilient: text-based section parsing with anchor fallbacks,
  never a hard-coded class selector.
- The human confirms before saving; nothing is written automatically.

## Tasks
- [x] T1 Add `extractChamberProfileFromPage` to `src/background.js` (innerText
  sections + tel/mailto/external anchors + maps link address + rating/Q&A regex).
- [x] T2 Add capture job (`normalizeChamberProfileUrl`, `findChamberProfileTab`,
  `startChamberProfileCapture`) and the `chamberProfileCapture` message.
- [x] T3 Review page: capture button, status, details list, auto-capture on match,
  conflict handling, message listener.
- [x] T4 Save handler: sanitize and store address/rating/reviews/hours/employees/
  services/categories/payment; add the CSV/XLSX columns.
- [x] T5 Docs (README) and verification.
- [x] T6 Capture the 15 newest reviews from `#ReviewSection`:
  `chamberReviewsReadyInPage`, `loadMoreChamberReviewsInPage` (one click on
  "Load More Reviews" and stop), `parseChamberReviewsFromPage` (DOM clustering,
  author/date/rating/text/business response), capture job
  `startChamberReviewsCapture` with `chamberReviewsProgress` /
  `chamberReviewsResult`, reviews panel in the review page with a "Copiar reseñas"
  action, `chamberReviewList` sanitization plus `chamberOfCommerceReviewList`,
  `chamberOfCommerceReviewCount` and `chamberOfCommerceReviewsLatest` in storage,
  and the two extra CSV/XLSX columns (34 total).

- [x] T7 Capture the profile header block
  (`body > main > div.bg-light.p-0.p-md-4 > section`): `extractChamberHeaderFromPage`
  (name, address, phone, email, website, rating, reviews, hours and the full visible
  text), run from the same profile job as an optional extra; `mergeChamberHeader`
  fills only empty profile fields; `chamberOfCommerceHeader` stores the text with its
  line breaks (2000 chars) and the "Encabezado Chamber" column exports it (35 total).

- [x] T8 Capture the header detail block
  (`body > main > div.bg-light.p-0.p-md-4 > section > div > div:nth-child(2)`):
  `extractChamberHeaderFromPage` now resolves the section and its detail node
  separately, reuses one `readBlock` reader for both, and returns `header.detail`
  plus `header.detailFields`; `mergeChamberHeader` falls back to the detail fields
  for empty values; `chamberOfCommerceHeaderDetail` stores the text and the
  "Detalle del encabezado" column exports it (36 total). When the section came from
  a fallback selector, the detail is looked up inside it via `:scope`.
- [x] T9 No duplicated text: the detail block is a child of the section, so its
  text is removed from `header.text` (`withoutDetail`, exact substring first, then
  a whitespace-tolerant regex, never returning empty). `header.text` keeps the top
  and bottom of the block only; the detail owns its own text and fields.

- [x] T10 Capture the related establishments grid
  (`body > main > div.bg-light.p-0.p-md-4 > section > div > div:nth-child(2) > div`,
  a `.row` of cards): `collectSimilar` reads every `a[href]` with an `h5`/`.card-title`,
  resolves the link against `location.href` and keeps only chamberofcommerce.com, and
  parses name, address (`address`, newlines joined with `,`, trailing phone removed),
  phone, review count and rating (star width / 24px, capped at 5). The grid text is
  removed from `header.detail` with `allowEmpty`, so detail keeps contact info only.
  `mergeChamberHeader` carries `profile.similar`; storage keeps
  `chamberOfCommerceSimilarList` (max 12, deduped by name+address),
  `chamberOfCommerceSimilarCount` and `chamberOfCommerceSimilarSummary` (one line for
  the "Similares Chamber" column, 37 total). The review page lists them under
  "Establecimientos parecidos".

## Acceptance criteria
- Selecting a match captures the profile and fills empty fields; existing values are
  never silently replaced.
- Detected extras render in the review page and survive save + reload.
- A Cloudflare challenge is solvable: the tab stays open and the job keeps retrying.
- Exports include the new fields.
- Review capture keeps at most 15 reviews, never clicks "Load More Reviews" more than
  once, and survives save + reload.

## Checks
- `node --check` on every touched JS file.
- Node harness: extractor against a fixture of the real Rehoboth profile text.
- Node harness: URL normalization and profile sanitization.
- Node harness: review parser, 15-review cap, load-more throttle and review
  sanitization.

## Progress
- [x] All tasks done.

## Verification evidence
- `node --check src/background.js src/popup/chamber-review.js src/popup/popup.js` OK.
- `/tmp/opencode/test-chamber-profile.js`: Rehoboth fixture yields name, address,
  phone, email, website, category, description, rating 4.5, 220 reviews, 7 days of
  hours, 20+ employees, 6 services, 5 related categories and 6 payment methods.
  Second fixture ("About" and name on separate lines, hours on one line, no rating)
  yields the expected values. Cloudflare "Just a moment" page returns
  `{ ok: false }`.
- `/tmp/opencode/test-chamber-profile-job.js`: with the profile tab already open the
  job extracts and publishes without opening a new tab; without it, the job opens
  one and publishes the same envelope.
- `/tmp/opencode/test-chamber-reviews.js`: 16 cards on the page return 15 reviews
  capped by the limit, with author, ISO date, rating, source and business response;
  22 visible cards still return 15; a challenge title and a short section return
  `ok: false`; load-more clicks once when the section is empty or short and does not
  click when 15 are already visible.
- `/tmp/opencode/test-chamber-reviews-job.js`: the job publishes
  `chamberReviewsProgress` (expand, then parse) and ends with
  `chamberReviewsResult { status: "ok", count: 2 }`, both reusing an open profile tab
  and opening a new one.
- `/tmp/opencode/test-chamber-reviews-save.js`: 24 inputs become 15 stored reviews
  (exact duplicate dropped, empty text dropped, over-long response trimmed, unknown
  rating dropped) and the latest ISO date is `2024-05-01`.
- `/tmp/opencode/test-chamber-header.js`: the exact selector returns name, address
  (from the maps link), phone, email, website, rating 4.5, 220 reviews and the
  "Open Now" line plus the full text; the detail node returns its own text and
  `detailFields` (phone, email, address, hours); **the detail text is removed from
  `header.text`** (exact substring and a whitespace-only variant); the similar grid
  yields the 8 cards of the real Little Rock page with name, absolute URL, address
  joined by commas, phone (empty for the card without one), rating from the star
  width (105.6px → 4.4, 24px → 1) and review count, and **its text is removed from
  `header.detail`** while a detail without grid keeps its full text; the fallback
  `main > div > section` returns the same data with its detail resolved inside it; a
  missing section and a Cloudflare page return `ok: false`; a `#ReviewSection` root
  is rejected.
- `/tmp/opencode/test-dashboard-prospects.js`: shared core in a VM with a fake
  `localStorage` — the demo record exposes its Chamber profile, `prospectKey`
  resolves to `cid:182294455` (and to `name | address` when the Maps URL is
  missing), the mark persists across a differently shaped export with the same
  cid, a `prospect: true` coming from the JSON is ignored (the store decides),
  `cleanRecord` emits `prospect: true` and strips `_prospect`/`_qual`, and a
  corrupted store falls back to `{}`.
- Headless Chrome (`--dump-dom` over `http://127.0.0.1:8000/dashboard/`) with the
  shipped `index.html`: the Chamber block renders in the pane (status, ★ 4.7 ·
  812 reseñas, profile link, 13 field rows, header, detail, 2 similar, 2 reviews),
  the table shows the Chamber column (`Verificado`) with 9 headers, and a
  duplicate-name fixture (`Take 5 Oil Change` ×2, distinct cids) selects and marks
  only the clicked record: store keys = `["cid:222"]`, chip count = 1, the
  prospects filter returns only that row, and unmarking empties the store. The
  ficha (`local.html`) seeded from the demo renders the prospect button in the
  marked state plus the full Chamber card (breadcrumb chain, similar list,
  reviews).
- `/tmp/opencode/test-chamber-similar-save.js`: 19 inputs become 12 entries (cap),
  the duplicate is dropped, invalid ratings (`9.9`) and non-digit counts are cleaned,
  relative links are resolved and query/hash stripped, and a foreign host yields an
  empty URL. The harness now loads `chamberPageUrl` (renamed from the old
  `chamberSimilarUrl` when the breadcrumb sanitizer started sharing it).
- `/tmp/opencode/test-chamber-profile-job.js`: the profile job now also pulls the
  header and its detail, fills empty phone/website/email from them and publishes
  `profile.header` + `profile.headerDetail`; when the header is unavailable the
  profile still publishes unchanged.
- Live DOM not exercised: Chamber blocks non-browser requests (403 Cloudflare), so
  the parser is text-based with anchor fallbacks and a minimum-signal guard. The
  review parser clusters cards by `tagName|classList` inside `#ReviewSection`.

## Dashboard: prospectos y datos de Chamber (T11)

- [x] T11 Dashboard consumes the captured Chamber profile and adds a manual
  prospect flag.
  - `dashboard-core.js`: `prospectKey` (Maps `cid`, else `name | address`),
    `readProspects`/`writeProspects`/`toggleProspect` over
    `localStorage["mapsScraper.prospects"]`; `normalizeRecord(raw, prospects)`
    adds `_prospect` and `cleanRecord` emits `prospect: true` only when marked.
    `CHAMBER_FIELDS`, `hasChamber`, `chamberReviews`, `chamberSimilar` are shared
    by both pages.
  - `dashboard.js`: chip **◆ Prospectos** with live count, `◆ Prospecto` tag in
    the feed, `◆ Marcar/Quitar prospecto` in the pane actions, a **Chamber of
    Commerce** block (status, profile link, fields, header, detail, similar list,
    reviews) in the detail pane, and a Chamber column in the table view. CSV
    import maps the Chamber headers too.
  - Selection identity is now `_id` (record index) instead of the business name:
    the exported data repeats names across chains (`Take 5 Oil Change`, `Mavis
    Tires & Brakes`…), so a name lookup could open or mark the wrong record. The
    feed, table, pane, copy, Maps, Chamber and ficha buttons all resolve through
    `selectedRecord()`, and `cleanRecord` strips `_id` so it never leaks into a
    copied JSON or a saved ficha.
  - `local.js`/`local.html`: the same prospect toggle in the ficha header and a
    full-width Chamber card with breadcrumb chain, similar establishments and the
    captured reviews.
  - `popup.js`: the JSON-LD directory path gets its own column
    (**Ruta Chamber** → `chamberOfCommerceBreadcrumb`, 38 total), so the CSV/XLSX
    exports carry it.
  - Demo record `Café Mokka` carries a complete Chamber profile so the UI is
    visible without a fresh export.

- [x] T12 Bulk-mark the profiles without a website as prospects.
  - `dashboard-core.js`: `markProspectsWithoutWebsite(records)` adds every record
    with an empty `website` to the store in one write, skips the ones already
    marked, skips nameless records (their key would be the garbage `" | "`), and
    returns how many were added.
  - `index.html` / `dashboard.js` / `dashboard.css`: **◆ Marcar sin web · N** in
    the feed header, with N = loaded records without a website that are still
    unmarked. It disables itself at 0, updates the chips and the panes after
    marking, and retitles to "no quedan locales sin sitio web" when done. Manual
    marks (added or removed) are respected: the bulk action only adds.
  - Verified in the VM harness (10 new assertions: only no-web, idempotent,
    junk/nameless never stored, empty input safe) and in headless Chrome (button
    enabled with N=1 → click marks exactly the no-web record, chip = 1, button
    disabled at 0, toast "1 local sin web marcado como prospecto"; after a full
    reload the same profile shows prospects=1 and pending=0).

- [x] T13 Auto-mark no-website profiles when an export is loaded.
  - `dashboard.js` `loadData`: when the payload comes from a file
    (`sourceName` present) it calls `markProspectsWithoutWebsite(results)` before
    normalizing, so every no-website record is a prospect by the time the feed
    renders; the toast reports how many were added. The demo bootstrap passes
    `sourceName = null` on purpose, so a first visit never seeds the store with
    the fictional demo records. The manual **◆ Marcar sin web** button stays as
    the explicit path and is disabled once nothing is pending.
  - Verified against the real export `data/google_maps_scrape_1796167873979.json`
    (25 rows, 9 without website) in headless Chrome: demo load leaves the store
    empty; loading the export marks exactly those 9 (0 for records with a site),
    chip = 9, pending = 0, button disabled, toast names the count; manually
    unmarking one leaves 8 and reloading the same export brings it back to 9.

- [x] T14 A manual unmark survives auto-marking on later loads.
  - `dashboard-core.js`: second store `mapsScraper.prospectSkips`
    (`readProspectSkips` / `writeProspectSkips`). `toggleProspect(rec, false)`
    records the baja; `toggleProspect(rec, true)` deletes it.
    `markProspectsWithoutWebsite` skips keys with a registered baja, and with
    `{ force: true }` it reverts them (explicit user action).
  - `dashboard.js`: the **◆ Marcar sin web · N** button passes `{ force: true }`,
    so a mass unmark is recoverable in one click while the automatic path on
    export load stays respectful. N still counts loaded no-web records that are
    not marked, so the button stays enabled while bajas are pending.
  - Verified: VM harness now 46 assertions (baja recorded, auto does not revert,
    force reverts and clears the baja, manual mark clears the baja, corrupted
    skip store falls back to `{}`); headless Chrome on the 9-no-web export:
    load → 9, unmark one → 8 with the baja stored, reload the same export → still
    8 (chip 8, pending 1), click the button → 9 and the baja is gone.

### Incident: stale cached `dashboard-core.js`
`python3 -m http.server` sends no `Cache-Control`, so Chrome applies heuristic
caching per resource and reused an old `dashboard-core.js` while revalidating
`dashboard.js` — the page died with `ReferenceError: readProspects is not
defined` even though the function exists on disk. The old server log proves it:
at 21:52–21:54 the browser requested `dashboard.js` (200/304) but never
requested `dashboard-core.js` at all.

- `dashboard/serve.py`: static server over the repo root that sends
  `Cache-Control: no-store, max-age=0` on every response (`--port`, default
  8000). The README now points to it instead of `python3 -m http.server`.
- `index.html` / `local.html`: a small inline guard between the core and the page
  script. On a `typeof` mismatch it logs the cause and prepends a
  `.stale-banner` telling the user to hard-reload, instead of dying with a
  cryptic `ReferenceError`.
- Evidence: clean-profile headless loads of `index.html` and `local.html` render
  16 feed items and no banner; swapping the core for an empty stub renders the
  banner with the hard-reload message.

### Incident: import dropped every record after the seventh
`.map(sanitizeImportedRecord)` passed `(element, index, array)`, so `index`
became the `depth` argument: everything from index 7 on hit
`depth > IMPORTED_MAX_DEPTH` and returned `null`, and the filter threw it away.
A 107-row export loaded as "Cargados 6 locales · 101 filas descartadas".

- `background.js`: the mapping moved into `sanitizeImportedRecords(list)` with an
  explicit arrow, plus a comment saying why the direct reference is wrong.
- Regression evidence: `test-extension-import.js` now runs the function over the
  real `data/google_maps_scrape_1796173865168.json` (107 rows → 107 survivors,
  no field loss, long strings still clamped) and the real-browser driver loads
  the same file through the popup: `hot.countRows() === 107` and the note reads
  "Cargados 107 locales" with no discard. 29 asserts in the VM harness, 27 in the
  browser.

### Incident: "solo 3 prospectos" era el service worker viejo

El archivo de 107 filas reportaba 3 prospectos. No era un bug nuevo: con el
`.map(sanitizeImportedRecord)` anterior sobrevivían 6 filas y **3 de esas 6 no
tenían sitio web**, así que el contador mostraba exactamente 3. La extensión
seguía corriendo el background viejo porque no se había recargado desde
`chrome://extensions`. Comprobado reproduciendo el bug a mano: 6 sobrevivientes,
3 sin web.

Para que un número que no cuadra se explique solo:

- `dashboard-core.js` gana `prospectStats(records)` → `{ withoutWebsite, marked,
  skipped }`, contando cada local una vez (clave ya vista) y separando los que
  quedan afuera por una baja manual. `pluralCount(n, singular, plural)` evita
  textos como "1 prospectos".
- El popup y el dashboard muestran la foto completa al cargar: `Cargados 107
  locales · 24 sin web · 24 prospectos`, más `N respetados por baja manual` y
  `N marcas del archivo` cuando corresponde. Si en el futuro el marcado no
  coincide, el motivo está escrito en la nota.

### Incident: el selector de archivo nativo a la vista

Bootstrap 3.3.7 trae `input[type=file]{display:block}`, y una regla de autor
siempre vence al `[hidden]` del navegador, así que el `<input type="file">`
oculto se dibujaba como "Seleccionar archivo" entre la barra y la grilla.
Corregido con `#loadJsonInput{display:none !important}`, que no afecta el
`input.click()` que dispara **📂 Cargar JSON**.

### Toolbar de la vista previa

Las cinco acciones pasaron de botones Bootstrap (`btn btn-sm btn-outline-*`,
con `padding:8px 16px !important` global) a pastillas propias `.tool-btn`:
altura 27 px, borde translúcido, hover y `:focus-visible`, `:disabled` al 45 %.
El título ocupa su línea y las acciones van debajo, con `role="toolbar"`.

- `Solo prospectos` lleva el contador como badge (`#prospectCount`) y se pinta
  ámbar con `.is-active` (antes alternaba `btn-warning`/`btn-outline-warning`).
- `Marcar/quitar prospecto` usa `.is-active`; `Chamber` es la acción azul;
  `Limpiar` es fantasma con hover rojo.
- La nota de carga pasó a banner ámbar suave, porque ahora es información de
  diagnóstico y no un pie de texto.
- Captura verificada en Chrome headless a 700 px: barra en una sola fila, nota
  legible, barra ámbar en la primera celda de cada prospecto y sin el input
  nativo a la vista.

### Incident: 32 prospectos en el dashboard, 3 en el popup

El dashboard mostraba 32 prospectos y la extensión 3. No era el filtro: eran dos
memorias distintas. El dashboard corre en `http://127.0.0.1:8000` y el popup en
`chrome-extension://glcfdjfeemihbfkpcfbgnhilniieahdb`; cada origen tiene su propio
`localStorage` y ninguno puede leer el del otro. Leído directo del LevelDB de
Helium:

| Origen | Marcas | Composición |
| --- | --- | --- |
| `http://127.0.0.1:8000` | 32 | 24 sin sitio (marcado masivo) + 8 con sitio (manuales) |
| `chrome-extension://glcfd…` | 3 | un solo marcado masivo sobre un conjunto de 3 |

Las 32 claves del dashboard y las 3 de la extensión existen todas en el archivo de
107 filas, así que `prospectKey` empareja bien: el problema es que las marcas
nunca se cruzaron.

- El archivo es el único canal. `cleanRecord` ya emite `prospect: true` (medido:
  32 sobre el store real), pero el dashboard solo tenía **Copiar todos**. Se
  agregó **Descargar JSON**, que baja el array filtrado con las marcas.
- `prospectStats` ahora devuelve `markedTotal` (todo local marcado del conjunto,
  tenga sitio o no). Antes `marked` miraba solo los sin web: al adoptar un export
  con marcas de locales con sitio, la nota decía 24 mientras el badge decía 32.

Verificado en VM con el store real de Helium y el archivo real: el export del
dashboard transporta 32 marcas, `adoptProspectFlags` las adopta y `prospectStats`
informa `{ withoutWebsite: 24, marked: 24, markedTotal: 32, skipped: 0 }`.

## Next step
Manual test in Chrome: reload the extension, capture a profile with reviews, export
JSON and load it in the dashboard (prospect toggle + Chamber block + filter).
Dashboard bridge still pending (content script on localhost pushing records
directly instead of loading the JSON by hand).

## Extension workflow (load export + prospects without leaving the popup)

- [x] T15 Load an export JSON from the popup and replace the session results.
  - `popup.html`: **📂 Cargar JSON** button plus a hidden
    `<input type="file" accept=".json">`; the same places reuse the existing
    preview toolbar, now wrapping (`flex-wrap`) because there are five actions.
  - `popup.js` `handleLoadJsonFile`: `FileReader` + `JSON.parse`; accepts a bare
    array or the `{ schemaVersion, meta, results }` envelope; clears `input.value`
    first so the same file can be picked twice; asks for confirmation only when
    the session already holds records, naming both counts.
  - `popup.js` also rejects a file over 20 MB before reading it: the whole array
    travels in one `sendMessage`, and a multi-megabyte message can fail without a
    usable error.
  - `background.js` `importScrapedData`: refuses while a scrape is running,
    caps the file at 20 000 records, and runs every record through
    `sanitizeImportedRecord` (depth 6, strings 20 000, arrays 500, and
    `__proto__`/`constructor`/`prototype` dropped) before replacing
    `scrapedData` and persisting it to `chrome.storage.session`. Rows without a
    name and a Maps URL are discarded and counted as `skipped`.
  - Failure paths restore the previous array and scraping state, so a bad file
    never leaves the session half-imported.
  - Verified with `/tmp/opencode/test-extension-import.js` (24 assertions over
    the real `sanitizeImportedRecord` and `adoptProspectFlags` sources): plain
    values, numbers/booleans kept, `null`/`undefined`/functions dropped, nested
    arrays, `__proto__` dropped with the global prototype intact, oversized text
    and arrays clamped, depth bounded.

- [x] T16 Prospects in the popup: mark, unmark, filter and share with the dashboard.
  - `popup.html` loads `../../dashboard/dashboard-core.js` before `popup.js`, so
    the store, the key function and `markProspectsWithoutWebsite` are the *same*
    code the dashboard runs (no second implementation to drift).
  - `popup.js`: `recordKey` memoizes `prospectKey` per record in a `WeakMap`
    because Handsontable asks for the mark cell by cell; `refreshGrid` reloads
    the visible rows; `refreshProspectUi` owns every control state;
    `toggleSelectedProspect` marks/unmarks the selected row through
    `toggleProspect` (so a manual unmark registers a baja); `toggleProspectsFilter`
    flips `◆ Solo prospectos · N`.
  - `Popup.css`: `.grid-note` for the load/filter status and an amber inset bar
    on the first cell of a marked row.
  - Handsontable 0.31.1 index semantics, verified in headless Chrome with a sorted
    grid: the `cells` callback receives **physical** row indexes and
    `getSourceDataAtRow` reads **physical** indexes, while `afterSelectionEnd`
    receives **visual** ones (hence the existing `toPhysicalRow`). Getting that
    wrong highlights or selects the wrong place once a column is sorted. `cells`
    also runs during construction, before `hot` is assigned, so the callback must
    tolerate `hot === null`.
  - On load the popup adopts `prospect: true` from the file
    (`adoptProspectFlags`) and then marks no-website records, in that order, so a
    file mark wins over a stale baja. `buildExportPayload` writes
    `prospect: true` for marked rows only.
  - Note: no auto-marking during live scraping on purpose — a live session is not
    a finished export and the user may still be deciding. Scraped sessions get
    the marks when the JSON is loaded, here or in the dashboard.
  - Verified in a real browser as well: a copy of the popup served from a temp
    tree (real `handsontable.full.min.js`, real `popup.js`, real CSS, stubbed
    `chrome.*`) passes 23 assertions in headless Chrome: first render, mark →
    class + store key, unmark label, sorting keeps the mark on the same record,
    selecting a *visual* row under a sort marks the right `cid`, filter narrows
    to the prospects with the right note, and a real `File` through `FileReader`
    replaces the grid and adopts both marks. No horizontal overflow at 760 px.
  - Verified with `/tmp/opencode/test-popup-prospects.js` (28 assertions over the
    real `popup.js` in a VM with a minimal DOM): button disabled without
    selection, mark → counter 1 → label flips to "Quitar", filter narrows to the
    marked row with the right note, export carries the flag only on marked rows,
    loading a file replaces the data and adopts the file mark plus the no-web
    mark, `clearData` resets rows, counter and note.

- [x] T17 The dashboard adopts `prospect: true` from a loaded file.
  - `dashboard-core.js` `adoptProspectFlags`: adds the marked keys and deletes
    their baja, because the file is an explicit statement about those places.
  - `dashboard.js` `loadData`: adoption runs before the no-website sweep and the
    toast reports both counts (`1 prospectos del archivo`).
  - Covered by the same VM harness (adoption count, idempotency, `"true"` as a
    string ignored, nameless rows ignored, file mark reverts a prior baja).

- [x] T18 README documents the popup round trip.
  - New section *Cargar un export y filtrar prospectos desde el popup*: what the
    import replaces, where the sanitizing happens, that marks and bajas live in
    the extension's `localStorage` under the same keys as the dashboard, and that
    the JSON is the channel that moves marks in both directions.

- [x] T19 JSON schema v2: per-profile id, editable index, Chamber pointer.
  - `stableProfileId(rec)` resolves, in order: the Maps place id from the `!19s`
    token (`place:ChIJ…`, cut at `?`/`#`/`!` because the token arrives with a
    query), the `ftid` pair `!1s0x…:0x…` lowercased (`ftid:`), the `?cid=` value
    (`cid:`), and finally `name:<nombre> | <dirección>`. All 107 rows of the real
    export resolve to 107 unique ids through `!19s`.
  - One durable store: `mapsScraper.profiles` = `{ [id]: { id, name, address,
    prospect, skippedAt, chamber: { status, profileUrl, checkedAt }, updatedAt } }`.
    `readProfiles`/`writeProfiles` replace the old two-store (marks + skips)
    atomicity; `toggleProspect` writes once and returns whether it persisted.
  - `legacyProspectKey` plus `migrateLegacyProspectStores(records)` translate
    `mapsScraper.prospects` / `mapsScraper.prospectSkips` into the index and only
    delete both stores once the index write succeeded. An unresolvable record's
    legacy key stays until a record can be matched, and re-running is idempotent.
  - `adoptProfileIndex(payload.profiles)` is the editable-file entry point:
    `prospect: true` marks, `skippedAt` records a baja, `prospect: false` without
    a baja is "no opinion" and never clears a local mark. Invalid ids are ignored.
  - `buildExportDocument(records, meta)` is the single export builder for popup
    and dashboard: `{ schemaVersion: 2, meta, profiles, results }`, with `id` and
    `prospect` resolved from the index, so one fact lives in one place. Full
    Chamber payloads stay in the row's `chamberOfCommerce*` fields; the index
    keeps only the pointer (no duplicated reviews).
  - `prepareImportedRecords(payload, { persist, autoMark })` is the single import
    pipeline for popup and dashboard (v1 arrays and v2 documents alike): migrate
    legacy stores → adopt the file index → adopt row flags → mark no-website rows
    → merge id/mark → sync Chamber pointers. `{ persist: false }` (demo) touches
    nothing. Both callers show `adopted + indexAdopted` profiles and
    `storageFailed` in the note instead of claiming a mark that never persisted.
  - `syncChamberPointers(records)` learns the pointer from any record that already
    has a Chamber status (a capture finished while the popup was closed), and
    `recordChamberPointer` is called from the Chamber review page right after a
    successful save, using the record the background returns so status, URL and
    `checkedAt` are identical to the stored row. `chamber-review.html` loads
    `dashboard-core.js` for that.
  - `prospectStats` returns `{ withoutWebsite, marked, markedTotal, skipped }`;
    the popup note and toast use `markedTotal`, so a baja explains the mismatch.
  - Exercised by `/tmp/opencode/test-dashboard-prospects.js` (17 groups: id
    fallbacks, alta/baja, quota failures, legacy migration, editable index,
    pointer round trip, v2 export → import round trip, baja that must not revive),
    `test-extension-import.js` (45 checks) and `test-popup-prospects.js`, plus the
    real-browser driver, which now also asserts schema v2, one index entry per
    row, ids on results and the 24 marks in the index.



- [x] T20 Revisión independiente del cambio v2 (8 hallazgos, todos cerrados).
  - La migración v1 borraba los dos stores viejos enteros aunque solo migrara
    parte: cargar un export chico perdía las marcas de los demás perfiles.
    `dropLegacyKeys` descarta solo las claves migradas y conserva el resto; cada
    local se migra cuando aparece en un lote.
  - `adoptProspectFlags` corría después del índice y resucitaba marcas borradas:
    un documento con `skippedAt` en `profiles` y `prospect: true` en `results`
    quedaba marcado. Ahora las filas cubiertas por `profiles` no se adoptan por
    separado (el índice manda) y una entrada con baja fuerza `prospect: false`.
  - `adoptProfileIndex` y `syncChamberPointers` pisaban el puntero con datos
    viejos. `newerChamberPointer` compara `checkedAt` (ISO) y
    `sameChamberPointer` evita reescrituras: cargar un export anterior no borra
    una revisión posterior, y recargar el mismo archivo es idempotente.
  - El popup mutaba el store antes de que el background aceptara el archivo; si
    rechazaba, las marcas quedaban adoptadas con la sesión vieja. Ahora manda las
    filas crudas, y `prepareImportedRecords` corre en el callback de éxito. La
    confirmación de reemplazo también va antes de cualquier escritura.
  - `dashboard.js` hacía un `readProfiles()` por fila al normalizar (O(n·store)
    con 20k filas). Ahora lee el store una vez y pasa el mapa.
  - `isProfileId` exige cuerpo no vacío: `"cid:"` o `"name: "` ya no quedan
    guardados ni viajan en cada export.
  - Si el índice local no se puede escribir al guardar una revisión de Chamber,
    el mensaje de la página lo dice en vez de afirmar que todo quedó guardado.
  - Comentario de `buildProfilesIndex` corregido: el índice guarda el puntero,
    no la ficha completa.

- [x] T21 Segunda ronda de revisión: precedencias de la marca y del puntero.
  - Cargar un export anterior revivía una baja local: ahora `adoptProfileIndex`
    compara `updatedAt` (`isOlderThanLocal`) y no pisa una opinión local más
    nueva. Un archivo más nuevo sí aplica, que es el canal de edición.
  - Una fila cubierta por una entrada "sin opinión" (`prospect: false` sin baja)
    perdía su marca. Ahora solo se excluyen de `adoptProspectFlags` las filas
    cubiertas por una entrada que opina (`indexEntryOpines`).
  - `checkedAt` se compara parseado (`pointerTime`): un valor editado a mano tipo
    "31/01/2026" ya no le gana a un ISO más nuevo ni degrada el puntero.
  - La migración v1 no pisa una decisión tomada en el índice v2 y descarta las
    claves consumidas aunque no haya nada que escribir (antes quedaban para
    siempre).
  - El conteo "perfiles del archivo" clampea cada paso a >= 0: el `-1` de un
    fallo de escritura ya no resta al total aplicado.
  - Si el índice no se puede escribir al abrir el popup, el aviso lo dice en vez
    de dejar el puntero de Chamber viejo en silencio.

- [x] T22 Tercera ronda: la fecha de la opinión se separa de la última escritura.
  - El veto por `updatedAt` rompía dos cosas: un sync de Chamber "rejuvenecía"
    una marca vieja y una edición del JSON sin tocar la fecha quedaba bloqueada
    sin explicación. El perfil ahora guarda `opinionAt` (marca o baja) separado
    de `updatedAt`; el veto compara `opinionAt` y el export lo incluye.
  - La carga cuenta los perfiles vetados (`blocked`) y las dos UIs avisan
    "sigue de baja (el archivo es anterior)" en vez de ignorarlos en silencio.
  - Para forzar desde el JSON: `opinionAt` posterior, o quitar las fechas de esa
    entrada (sin evidencia de antigüedad manda el archivo).
  - `skippedAt` que no es string ya no opina: una entrada `{skippedAt: true}` no
    puede borrar una marca local.
  - La migración v1 ya no confunde un auto-marcado (local sin web) con una
    decisión: solo `skippedAt`/`opinionAt` bloquean la clave vieja, así una baja
    v1 se migra aunque el perfil esté auto-marcado.
  - El aviso de "no se pudo escribir el índice" ya no lo borra el `clearWarning`
    del import.

- [x] T23 Ajustes finos de la opinión por perfil.
  - La migración podía dejar `prospect: true` y `skippedAt` a la vez cuando la
    misma clave existía en los dos stores viejos. La baja gana.
  - Una entrada del archivo sin fechas grababa "ahora" como `opinionAt` y se
    reescribía en cada carga. Ahora queda `null` y la adopción es idempotente;
    `opinionAt` solo se mueve cuando la opinión cambia de verdad.
  - Revivir una baja desde "marcar sin web" sella `opinionAt`: era la única
    acción explícita que quedaba a merced de un archivo viejo.
  - El aviso pasó a "conserva tu decisión local (el archivo es anterior)": decir
    "sigue de baja" mentía cuando la opinión local era una marca.
  - El aviso de índice no escribible sobrevive a iniciar un scrape o cambiar a
    modo lote.
