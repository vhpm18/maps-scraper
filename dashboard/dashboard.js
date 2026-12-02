/**
 * Maps Scraper · Agent Inbox (dashboard.js)
 *
 * UI de la bandeja: carga exports (JSON esquema v1 o CSV del scraper), filtra por
 * chips, califica y muestra detalle. La normalización/calificación vive en
 * dashboard-core.js (compartida con la ficha detallada local.html).
 */

'use strict';

const state = {
  meta: null,
  records: [],     // normalizados + calificados, orden original
  chip: "all",
  selectedId: null // _id del local seleccionado (los nombres se repiten entre cadenas)
};

const el = id => document.getElementById(id);

/** Registro seleccionado. Los nombres pueden repetirse (cadenas), el índice no. */
const selectedRecord = () => state.records.find(r => r._id === state.selectedId) || null;

/* ── Carga de datos ─────────────────────────────────────────────────────── */
function loadData(payload, sourceName) {
  let results = [];
  let meta = null;
  if (Array.isArray(payload)) {
    results = payload;
  } else if (payload && Array.isArray(payload.results)) {
    results = payload.results;
    meta = payload.meta || null;
  } else {
    showToast("El archivo no parece un export de Maps Scraper");
    return;
  }
  // Un export real pasa por el pipeline compartido: migra los stores viejos,
  // adopta el índice `profiles` del archivo, adopta las marcas de fila y marca
  // los locales sin web. El demo no toca el store: sembraría perfiles
  // ficticios en la primera visita.
  const prepared = prepareImportedRecords(payload, { persist: Boolean(sourceName) });
  if (!prepared) {
    showToast("El archivo no parece un export de Maps Scraper");
    return;
  }
  const stats = sourceName ? prospectStats(prepared.records) : null;
  // Un solo `localStorage` leído para toda la grilla: `normalizeRecord` sin mapa
  // haría un JSON.parse del store por fila.
  const loadedProfiles = readProfiles();
  state.records = prepared.records.map((rec, index) => {
    const record = normalizeRecord(rec, loadedProfiles);
    record._id = index;   // identidad de sesión: único aunque se repita el nombre
    return record;
  });
  state.meta = meta;
  state.selectedId = null;
  state.chip = "all";
  document.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c.dataset.chip === "all"));
  const chip = el("sourceChip");
  if (sourceName) { chip.hidden = false; chip.textContent = `📄 ${sourceName}`; }
  const m = state.meta || {};
  el("metaLine").textContent =
    `${m.source ? prettySource(m.source) : "fuente desconocida"}` +
    ` · ${state.records.length} locales` +
    `${m.scrapedAt ? " · " + String(m.scrapedAt).slice(0, 16).replace("T", " ") : ""}` +
    `${m.generator ? " · " + m.generator : ""}`;
  updateChipCounts();
  renderFeed();
  renderTable();
  renderPane();
  const loaded = [`Cargados ${pluralCount(state.records.length, "local", "locales")}`];
  if (stats) {
    loaded.push(pluralCount(stats.withoutWebsite, "sin web", "sin web"));
    loaded.push(pluralCount(stats.markedTotal, "prospecto", "prospectos"));
    if (stats.skipped) {
      loaded.push(pluralCount(stats.skipped, "respetado por baja manual", "respetados por baja manual"));
    }
  }
  // Un `-1` de un paso no puede restar del total que sí se aplicó.
  const fromFile = Math.max(0, prepared.adopted) + Math.max(0, prepared.indexAdopted);
  if (fromFile > 0) loaded.push(pluralCount(fromFile, "perfil del archivo", "perfiles del archivo"));
  if (prepared.blocked > 0) {
    loaded.push(pluralCount(prepared.blocked, "conserva tu decisión local (el archivo es anterior)", "conservan tu decisión local (el archivo es anterior)"));
  }
  if (prepared.storageFailed) loaded.push("no se pudieron guardar algunas marcas");
  showToast(loaded.join(" · "));
}

/* ── Filtros (chips) ────────────────────────────────────────────────────── */
function hasSignal(rec) {
  return !["activa", "none", "pending"].includes(rec._status.key);
}
function filterRecords() {
  switch (state.chip) {
    case "hot":      return state.records.filter(r => r._qual.band === "hot");
    case "signal":   return state.records.filter(hasSignal);
    case "noweb":    return state.records.filter(r => !r.website);
    case "prospects":return state.records.filter(r => r._prospect);
    default:         return state.records.slice();
  }
}
function updateChipCounts() {
  const counts = {
    all: state.records.length,
    hot: state.records.filter(r => r._qual.band === "hot").length,
    signal: state.records.filter(hasSignal).length,
    noweb: state.records.filter(r => !r.website).length,
    prospects: state.records.filter(r => r._prospect).length
  };
  Object.entries(counts).forEach(([k, v]) => {
    const n = document.querySelector(`.chip-n[data-n="${k}"]`);
    if (n) n.textContent = v;
  });
  refreshMarkNoWeb();
}

/** Botón «Marcar sin web»: cuántos locales sin sitio quedan por marcar. */
function refreshMarkNoWeb() {
  const btn = el("markNoWebBtn");
  const n = el("markNoWebN");
  if (!btn || !n) return;
  const pending = state.records.filter(r => !r.website && !r._prospect).length;
  n.textContent = pending;
  btn.disabled = pending === 0;
  btn.title = pending
    ? `Marca como prospectos los ${pending} locales cargados sin sitio web`
    : "No quedan locales sin sitio web por marcar";
}

/* ── Render: feed ───────────────────────────────────────────────────────── */
function renderFeed() {
  const list = el("feedList");
  const rows = filterRecords().sort((a, b) => b._qual.score - a._qual.score);
  list.innerHTML = rows.map(rec => `
    <button class="item ${state.selectedId === rec._id ? "sel" : ""}" role="listitem" data-id="${rec._id}" aria-current="${state.selectedId === rec._id}">
      <span class="badge ${rec._qual.band}" aria-hidden="true">${rec._qual.band === "hot" ? "★" : rec._qual.band === "warm" ? "⚠" : "·"}</span>
      <span>
        <span class="t">${esc(rec.name)}${rec._prospect ? ` <span class="tag-prospect" title="Marcado como prospecto">◆ Prospecto</span>` : ""}</span>
        <span class="m">${esc(rec.category || "—")} · ${esc(shortAddr(rec.address))} — score ${rec._qual.score}: ${esc(shortWhy(rec))}</span>
        <span class="meta">★ ${fmtRating(rec)} · ${fmtReviews(rec)} reseñas · web ${rec.website ? (rec._status.cls === "ok" ? "✓" : "⚠ " + esc(rec._status.label)) : "—"} · tel ${rec.phone ? "✓" : "—"} · ${esc((rec.scrapedAt || "").slice(11, 16))}${hasChamber(rec) ? ` · chamber ${rec.chamberOfCommerceStatus === "Verificado" ? "✓" : "·"}` : ""}</span>
      </span>
      <span class="score-big s-${rec._qual.band}">${rec._qual.score}</span>
    </button>
  `).join("");
  const empty = el("feedEmpty");
  if (!rows.length) {
    empty.hidden = false;
    empty.innerHTML = state.records.length
      ? "Ningún local cumple este filtro. Probá con <b>Todos</b>."
      : "Sin datos. Cargá un export con <b>Cargar JSON</b> o arrastrándolo a la ventana.";
  } else {
    empty.hidden = true;
  }
}

function shortAddr(a) { return String(a || "").split(",").slice(1).join(",").trim() || String(a || "").trim(); }
function shortWhy(rec) {
  const q = rec._qual;
  if (q.band === "hot") return `top reseñas${rec.phone ? ", contacto completo" : ""}, sitio ${rec._status.key === "activa" ? "activo" : "con señal"}`;
  if (q.band === "warm") return "con señal de oportunidad";
  return rec.website ? "datos incompletos" : "sin sitio ni datos completos";
}

const US_STATES = new Map([
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"],
  ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["FL", "Florida"], ["GA", "Georgia"],
  ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"],
  ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"],
  ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"],
  ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"],
  ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"],
  ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"],
  ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"],
  ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
  ["DC", "District of Columbia"]
]);

function chamberWhere(address) {
  const parts = String(address || "").split(",").map(part => part.trim()).filter(Boolean);
  return parts.slice(-2).join(", ");
}

// Página humana de resultados: muestra perfiles clicables, no JSON.
function chamberSearchUrl(record) {
  const search = new URL("https://www.chamberofcommerce.com/search");
  search.searchParams.set("what", record.name);
  const where = chamberWhere(record.address);
  if (where) search.searchParams.set("where", where);
  return search.href;
}

// Endpoint JSON: solo se usa en el flujo avanzado que arma la URL desde el slug.
function chamberJsonSearchUrl(record) {
  const search = new URL("https://www.chamberofcommerce.com/search/businesssearch");
  search.searchParams.set("what", record.name);
  const addressTail = String(record.address || "").split(",").at(-1).trim()
    .replace(/\s+\d{5}(?:-\d{4})?$/, "");
  const stateName = US_STATES.get(addressTail.toUpperCase()) ||
    [...US_STATES.values()].find(name => name.toLowerCase() === addressTail.toLowerCase());
  if (stateName) search.searchParams.set("cityId", `, ${stateName}`);
  return search.href;
}

/* ── Chamber of Commerce: datos capturados en el perfil ─────────────────── */
function fmtChamberDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? raw.slice(0, 16).replace("T", " ") : date.toISOString().slice(0, 16).replace("T", " ");
}

function chamberFieldRows(rec) {
  return CHAMBER_FIELDS.map(([label, key]) => {
    const value = key === "chamberOfCommerceCheckedAt" ? fmtChamberDate(rec[key]) : String(rec[key] || "").trim();
    if (!value) return "";
    const display = key === "chamberOfCommerceWebsite"
      ? `<a href="${esc(value)}" target="_blank" rel="noopener">${esc(hostOf(value))}</a>`
      : esc(value);
    return `<dt>${esc(label)}</dt><dd>${display}</dd>`;
  }).join("");
}

function chamberSimilarBlock(rec) {
  const list = chamberSimilar(rec);
  if (!list.length) {
    return rec.chamberOfCommerceSimilarSummary
      ? `<p class="cd-text">${esc(rec.chamberOfCommerceSimilarSummary)}</p>`
      : "";
  }
  const items = list.map(item => {
    const name = item.url
      ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.name || hostOf(item.url))}</a>`
      : esc(item.name || "(sin nombre)");
    const meta = [
      item.rating ? `★ ${item.rating}` : "",
      item.reviews ? `${item.reviews} reseñas` : "",
      item.phone || ""
    ].filter(Boolean).join(" · ");
    return `<li>${name}${meta ? ` <span class="cd-meta">${esc(meta)}</span>` : ""}${item.address ? `<span class="cd-addr">${esc(item.address)}</span>` : ""}</li>`;
  }).join("");
  return `<ul class="similar-list">${items}</ul>`;
}

function chamberReviewBlock(rec) {
  const reviews = chamberReviews(rec);
  if (!reviews.length) return "";
  const items = reviews.map(review => {
    const origin = [review.source, review.date || review.isoDate].filter(Boolean).join(" · ");
    return `<li>
      <div class="review-meta"><b>${esc(review.author || "Anónimo")}</b>${review.rating ? ` <span class="review-rating">★ ${esc(review.rating)}</span>` : ""}${origin ? ` <span class="review-origin">${esc(origin)}</span>` : ""}</div>
      <p class="review-text">${esc(review.text || "")}</p>
      ${review.response ? `<p class="review-response"><b>Respuesta del negocio:</b> ${esc(review.response)}</p>` : ""}
    </li>`;
  }).join("");
  return `<details class="cd-block"><summary>Reseñas capturadas (${reviews.length})</summary><ul class="review-list">${items}</ul></details>`;
}

/** Bloque completo del perfil; vacío cuando el local nunca se revisó en Chamber. */
function chamberBlock(rec) {
  if (!hasChamber(rec)) return "";
  const status = rec.chamberOfCommerceStatus || "Sin revisar";
  const ok = status === "Verificado";
  const head = [
    rec.chamberOfCommerceRating ? `★ ${esc(rec.chamberOfCommerceRating)}` : "",
    rec.chamberOfCommerceReviews ? `${esc(rec.chamberOfCommerceReviews)} reseñas` : ""
  ].filter(Boolean).join(" · ");
  const profile = rec.chamberOfCommerceUrl
    ? `<a href="${esc(rec.chamberOfCommerceUrl)}" target="_blank" rel="noopener noreferrer">Ver perfil en Chamber ↗</a>`
    : "";
  const rows = chamberFieldRows(rec);
  const header = rec.chamberOfCommerceHeader
    ? `<details class="cd-block"><summary>Encabezado del perfil</summary><p class="cd-text">${esc(rec.chamberOfCommerceHeader)}</p></details>`
    : "";
  const detail = rec.chamberOfCommerceHeaderDetail
    ? `<details class="cd-block"><summary>Detalle del encabezado</summary><p class="cd-text">${esc(rec.chamberOfCommerceHeaderDetail)}</p></details>`
    : "";
  const similarCount = chamberSimilar(rec).length;
  const similar = similarCount || rec.chamberOfCommerceSimilarSummary
    ? `<details class="cd-block"><summary>Establecimientos parecidos${similarCount ? ` (${similarCount})` : ""}</summary>${chamberSimilarBlock(rec)}</details>`
    : "";

  return `<details class="chamber-data" open>
    <summary>Chamber of Commerce <span class="cd-status ${ok ? "ok" : "warn"}">${esc(status)}</span>${head ? ` <span class="cd-head">${head}</span>` : ""}</summary>
    ${profile ? `<p class="cd-link">${profile}</p>` : ""}
    ${rows ? `<dl class="kv">${rows}</dl>` : ""}
    ${header}${detail}${similar}${chamberReviewBlock(rec)}
  </details>`;
}

/* ── Render: panel de detalle ───────────────────────────────────────────── */
function renderPane() {
  const rec = selectedRecord();
  const body = el("paneBody");
  el("paneName").textContent = rec ? rec.name : "—";
  const pill = el("paneStatus");
  pill.className = "pill " + (rec ? rec._status.cls : "");
  pill.querySelector("span").textContent = rec ? rec._status.label : "—";
  el("copyOneBtn").disabled = !rec;
  el("openFileBtn").disabled = !rec;
  el("mapsBtn").disabled = !rec || !rec.mapsUrl;
  el("chamberBtn").disabled = !rec || !rec.name;
  const prospectBtn = el("paneProspectBtn");
  prospectBtn.disabled = !rec;
  prospectBtn.classList.toggle("on", !!(rec && rec._prospect));
  prospectBtn.setAttribute("aria-pressed", String(!!(rec && rec._prospect)));
  prospectBtn.textContent = rec && rec._prospect ? "◆ Quitar prospecto" : "◆ Marcar prospecto";

  if (!rec) {
    body.innerHTML = `<p class="placeholder">Elegí un local de la bandeja para ver su detalle y copiar su JSON.</p>`;
    return;
  }

  const wr = rec._webResults.length
    ? rec._webResults.map(w => `<li>${esc(w.title)}${w.url ? ` — <a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(hostOf(w.url))}</a>` : ""}${w.snippet ? `<br><span style="color:var(--dim)">${esc(w.snippet)}</span>` : ""}</li>`).join("")
    : "—";
  const why = rec._qual.why.map(w => w.replace(/(\+\d+)$/, "<b>$1</b>")).join(" · ");
  const siteLabel = rec.website
    ? `<a href="${esc(rec.website)}" target="_blank" rel="noopener">${esc(hostOf(rec.website))}</a>${rec._kind !== "own" ? ` · <span style="color:var(--amber)">red social</span>` : ""} · ${esc(rec._status.label)}`
    : "—";
  const chamberUrl = chamberSearchUrl(rec);
  const chamberJsonUrl = chamberJsonSearchUrl(rec);

  body.innerHTML = `
    <dl class="kv">
      <dt>Valoración</dt><dd><b>★ ${fmtRating(rec)}</b> (${fmtReviews(rec)} reseñas)</dd>
      <dt>Categoría</dt><dd>${esc(rec.category || "—")}</dd>
      <dt>Dirección</dt><dd>${esc(rec.address || "—")}</dd>
      <dt>Teléfono</dt><dd>${rec.phone ? esc(rec.phone) : "—"}</dd>
      <dt>Teléfonos adicionales</dt><dd>${esc(rec.additionalPhones || "—")}</dd>
      <dt>Emails públicos</dt><dd>${esc(rec.emails || "—")}</dd>
      <dt>Redes sociales</dt><dd>${esc(rec.socialProfiles || "—")}</dd>
      <dt>Sitio</dt><dd>${siteLabel}</dd>
      <dt>Horarios</dt><dd>${esc(rec._hours || "—")}</dd>
      <dt>Plus Code</dt><dd>${esc(rec.plusCode || "—")}</dd>
      <dt>Score</dt><dd><b class="s-${rec._qual.band}" style="font-family:var(--mono)">${rec._qual.score} / 92</b></dd>
    </dl>
    <div class="why">
      <span class="lbl">Por qué este score (heurística del dashboard)</span>
      ${why}
    </div>
    ${chamberBlock(rec)}
    <div style="margin-bottom:6px;font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--dim)">Resultados web (${rec._webResults.length ? rec._webResults.length : "ninguno"})</div>
    <ul style="list-style:none;margin-bottom:14px;font-size:12.5px;color:var(--muted)">${wr}</ul>
    <pre class="json" aria-label="Registro JSON del local">${esc(JSON.stringify(cleanRecord(rec), null, 2))}</pre>
    <details class="chamber-panel" id="chamberPanel">
      <summary>Opciones de Chamber of Commerce</summary>
      <p>Abre la búsqueda del negocio en el directorio oficial con su nombre y ubicación. Las coincidencias aparecen como perfiles: abrí la que coincida por nombre y dirección.</p>
      <a class="chamber-query-link" href="${esc(chamberUrl)}" target="_blank" rel="noopener noreferrer">Buscar en Chamber ↗</a>
      <details class="chamber-advanced">
        <summary>Avanzado: armar la URL desde el JSON</summary>
        <p>Si preferís el flujo por slug, abrí la respuesta JSON, copiala completa y pegala acá.</p>
        <a class="chamber-json-link" href="${esc(chamberJsonUrl)}" target="_blank" rel="noopener noreferrer">Abrir respuesta JSON ↗</a>
        <label for="chamberJsonInput">Respuesta JSON de búsqueda</label>
        <textarea id="chamberJsonInput" rows="5" spellcheck="false" aria-describedby="chamberJsonHelp" maxlength="1000000"></textarea>
        <small id="chamberJsonHelp">La respuesta JSON se abre en otra pestaña. Este dashboard no automatiza la extracción ni salta verificaciones del sitio.</small>
        <button class="btn chamber-parse" id="parseChamberResultsBtn" type="button">Mostrar opciones</button>
      </details>
      <p class="chamber-status" id="chamberStatus" role="status" aria-live="polite"></p>
      <ul class="chamber-results" id="chamberResults"></ul>
    </details>`;
}

/* ── Render: vista tabla ────────────────────────────────────────────────── */
function renderTable() {
  const rows = filterRecords().sort((a, b) => b._qual.score - a._qual.score);
  el("tableBody").innerHTML = rows.map(rec => `
    <tr data-id="${rec._id}">
      <td>${esc(rec.name)}${rec._prospect ? ` <span class="tag-prospect">◆</span>` : ""}</td>
      <td class="num">${fmtRating(rec)}</td>
      <td class="num">${fmtReviews(rec)}</td>
      <td>${esc(rec.category || "—")}</td>
      <td><span class="pill ${rec._status.cls}"><i></i>${esc(rec._status.label)}</span></td>
      <td>${hasChamber(rec) ? `<span class="pill ${rec.chamberOfCommerceStatus === "Verificado" ? "ok" : "warn"}"><i></i>${esc(rec.chamberOfCommerceStatus || "Sin revisar")}</span>` : "—"}</td>
      <td class="site-cell">${rec.website ? esc(hostOf(rec.website)) : "—"}</td>
      <td class="site-cell">${rec.phone ? esc(rec.phone) : "—"}</td>
      <td>${esc(rec.address || "—")}</td>
    </tr>`).join("");
  el("tableEmpty").hidden = rows.length > 0;
}

/* ── Eventos ────────────────────────────────────────────────────────────── */
document.addEventListener("click", e => {
  if (e.target.closest("#markNoWebBtn")) {
    // Acción explícita: revierte las bajas manuales que queden pendientes.
    const added = markProspectsWithoutWebsite(state.records, { force: true });
    if (added === -1) {
      showToast("No se pudieron guardar las marcas: el almacenamiento del navegador está lleno");
      refreshMarkNoWeb();
      return;
    }
    if (!added) {
      showToast("Los locales sin web ya estaban marcados");
      refreshMarkNoWeb();
      return;
    }
    const profiles = readProfiles();
    state.records.forEach(r => { r._prospect = isProspectEntry(profiles[stableProfileId(r)]); });
    updateChipCounts();
    renderFeed(); renderTable(); renderPane();
    showToast(added === 1
      ? "1 local sin web marcado como prospecto"
      : `${added} locales sin web marcados como prospectos`);
    return;
  }

  if (e.target.closest("#paneProspectBtn")) {
    const rec = selectedRecord();
    if (!rec) return;
    const next = !rec._prospect;
    if (!toggleProspect(rec, next)) {
      showToast("No se pudo guardar la marca: el almacenamiento del navegador está lleno");
      return;
    }
    rec._prospect = next;
    updateChipCounts();
    renderFeed(); renderTable(); renderPane();
    showToast(rec._prospect ? `${rec.name} marcado como prospecto` : `${rec.name} ya no es prospecto`);
    return;
  }

  const parseChamberButton = e.target.closest("#parseChamberResultsBtn");
  if (parseChamberButton) {
    parseChamberResults();
    return;
  }

  const chip = e.target.closest(".chip");
  if (chip) {
    state.chip = chip.dataset.chip;
    document.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c === chip));
    renderFeed(); renderTable();
    return;
  }
  const item = e.target.closest(".item");
  if (item) {
    const id = Number(item.dataset.id);
    state.selectedId = state.selectedId === id ? null : id;
    renderFeed(); renderPane();
    return;
  }
  const trow = e.target.closest("#tableBody tr");
  if (trow) {
    state.selectedId = Number(trow.dataset.id);
    setView("inbox");
    renderFeed(); renderPane();
    return;
  }
});

function setView(mode) {
  const inbox = el("inboxShell"), table = el("tableView"), btn = el("viewToggle");
  const showTable = mode === "table";
  inbox.hidden = showTable;
  table.hidden = !showTable;
  btn.textContent = showTable ? "Vista bandeja" : "Vista tabla";
  btn.setAttribute("aria-pressed", String(showTable));
}
el("viewToggle").addEventListener("click", () => setView(el("tableView").hidden ? "table" : "inbox"));

/* Copiar con feedback (clipboard API + fallback execCommand) */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  showToast("Copiado ✓");
}
el("copyOneBtn").addEventListener("click", () => {
  const rec = selectedRecord();
  if (rec) copyText(JSON.stringify(cleanRecord(rec), null, 2));
});
el("copyAllBtn").addEventListener("click", () => {
  copyText(JSON.stringify(filterRecords().sort((a, b) => b._qual.score - a._qual.score).map(cleanRecord), null, 2));
});
/* El único canal entre las marcas del dashboard (origen http://127.0.0.1:8000)
   y las de la extensión (origen chrome-extension://) es el archivo: son dos
   localStorage distintos. Descargar con `cleanRecord` mete `prospect: true` en
   cada local marcado, y el popup las adopta al cargar este JSON. */
el("downloadJsonBtn").addEventListener("click", () => {
  // Siempre el documento completo, nunca el filtro activo: si exportáramos lo
  // que está a la vista, el archivo perdería los locales ocultos y al abrirlo
  // en la extensión ya no tendríamos la misma información. El documento v2
  // lleva el índice `profiles` (marca, baja y puntero de Chamber) además de
  // cada local con su id estable.
  const rows = state.records.slice().sort((a, b) => b._qual.score - a._qual.score);
  const document_ = buildExportDocument(rows, state.meta || { source: "dashboard" });
  const marks = Object.values(document_.profiles).filter((p) => p.prospect && !p.skippedAt).length;
  const blob = new Blob([JSON.stringify(document_, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `google_maps_scrape_${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Descargados ${pluralCount(rows.length, "local", "locales")} · ${pluralCount(marks, "marca", "marcas")} ✓`);
});
el("mapsBtn").addEventListener("click", () => {
  const rec = selectedRecord();
  if (rec && rec.mapsUrl) window.open(rec.mapsUrl, "_blank", "noopener");
});
el("chamberBtn").addEventListener("click", () => {
  const rec = selectedRecord();
  if (!rec || !rec.name) return;
  const panel = el("chamberPanel");
  const searchLink = panel?.querySelector(".chamber-query-link");
  if (!panel || !searchLink) return;
  panel.open = true;
  const paneBody = el("paneBody");
  const panelTop = paneBody.scrollTop + panel.getBoundingClientRect().top - paneBody.getBoundingClientRect().top;
  paneBody.scrollTop = panelTop;
  window.open(searchLink.href, "_blank", "noopener,noreferrer");
  el("chamberStatus").textContent = `Búsqueda abierta para ${rec.name}. Abrí la coincidencia que corresponda por nombre y dirección.`;
});

function parseChamberPlaces(payload) {
  if (Array.isArray(payload?.result?.result)) return payload.result.result;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    return Object.entries(payload)
      .filter(([key, value]) => /^\d+$/.test(key) && value && typeof value === "object")
      .map(([, value]) => value);
  }
  return [];
}

function chamberProfileUrl(slug) {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)*$/i.test(slug)) {
    return null;
  }
  const profile = new URL(slug, "https://www.chamberofcommerce.com/");
  return profile.origin === "https://www.chamberofcommerce.com" ? profile.href : null;
}

function parseChamberResults() {
  const status = el("chamberStatus");
  const resultsList = el("chamberResults");
  resultsList.replaceChildren();
  status.classList.remove("error");

  let payload;
  try {
    payload = JSON.parse(el("chamberJsonInput").value);
  } catch {
    status.textContent = "No se pudo leer el JSON. Copia la respuesta completa desde la pestaña de Chamber e inténtalo otra vez.";
    status.classList.add("error");
    return;
  }

  const seenSlugs = new Set();
  const places = parseChamberPlaces(payload).filter(place => {
    if (!place || place.type !== "place" || typeof place.name !== "string" || !place.name.trim()) return false;
    const profileUrl = chamberProfileUrl(place.slug);
    if (!profileUrl || seenSlugs.has(place.slug)) return false;
    seenSlugs.add(place.slug);
    return true;
  });

  if (!places.length) {
    status.textContent = "El JSON no contiene perfiles válidos. Busca una respuesta con resultados de tipo «place».";
    return;
  }

  const items = places.map(place => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    const address = document.createElement("span");
    link.href = chamberProfileUrl(place.slug);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = place.name.trim();
    address.textContent = String(place.address || "Dirección no disponible");
    item.append(link, address);
    return item;
  });
  resultsList.replaceChildren(...items);
  status.textContent = `Se encontraron ${places.length} perfiles. Elige el que coincida por nombre y dirección.`;
}

/* Ficha detallada en pestaña nueva (local.html lee el registro de localStorage) */
el("openFileBtn").addEventListener("click", () => {
  const rec = selectedRecord();
  if (!rec) return;
  try { localStorage.setItem("mapsScraper.selected", JSON.stringify(cleanRecord(rec))); } catch (e) { /* modo privado */ }
  window.open("local.html", "_blank");
});

/* Toast */
let toastTimer = null;
function showToast(msg) {
  const t = el("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
}

/* Carga de archivo: botón + drag & drop en toda la ventana */
el("loadBtn").addEventListener("click", () => el("fileInput").click());
el("fileInput").addEventListener("change", e => {
  const f = e.target.files[0];
  if (f) readFile(f);
  e.target.value = "";
});
const dz = el("dropzone");
window.addEventListener("dragover", e => {
  // Solo reaccionamos a arrastres de archivos; evita mostrar el overlay al arrastrar texto.
  const types = e.dataTransfer ? Array.from(e.dataTransfer.types || []) : [];
  if (!types.includes("Files")) return;
  e.preventDefault();
  dz.hidden = false;
});
window.addEventListener("dragleave", e => { if (e.relatedTarget === null) dz.hidden = true; });
window.addEventListener("drop", e => {
  e.preventDefault();
  dz.hidden = true;
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) readFile(f);
});

/* Lectura de archivo: JSON (esquema v1 o array) con fallback a CSV del scraper. */
function readFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result);
    try {
      loadData(JSON.parse(text), file.name);
    } catch (jsonErr) {
      const rows = rowsFromCsv(text);
      if (rows) {
        loadData({ meta: { source: "CSV: " + file.name, scrapedAt: new Date().toISOString(), count: rows.length, generator: "import CSV" }, results: rows }, file.name);
      } else {
        showToast("No se pudo leer " + file.name + ": no es JSON válido ni un CSV del scraper");
      }
    }
  };
  reader.readAsText(file);
}

/* Mapa de encabezados del CSV exportado por el popup (columnsDef) → campos internos. */
const CSV_FIELD_MAP = {
  "nombre":"name", "valoración":"rating", "valoracion":"rating",
  "reseñas":"reviews", "resenas":"reviews",
  "categoría":"category", "categoria":"category",
  "dirección":"address", "direccion":"address",
  "sitio web":"website", "estado web":"webStatus", "teléfono":"phone", "telefono":"phone",
  "teléfonos adicionales":"additionalPhones", "telefonos adicionales":"additionalPhones",
  "emails públicos":"emails", "emails publicos":"emails", "redes sociales":"socialProfiles",
  "plus code":"plusCode", "horarios":"hours", "resultados web":"webResults",
  "url de maps":"mapsUrl", "fecha captura":"scrapedAt",
  // Columnas de Chamber (el CSV trae los textos y el resumen; las listas
  // completas de reseñas y parecidos solo viajan en el JSON).
  "estado chamber":"chamberOfCommerceStatus", "perfil chamber":"chamberOfCommerceUrl",
  "categoría chamber":"chamberOfCommerceCategory", "categoria chamber":"chamberOfCommerceCategory",
  "descripción chamber":"chamberOfCommerceDescription", "descripcion chamber":"chamberOfCommerceDescription",
  "email chamber":"chamberOfCommerceEmail",
  "teléfono chamber":"chamberOfCommercePhone", "telefono chamber":"chamberOfCommercePhone",
  "web chamber":"chamberOfCommerceWebsite",
  "dirección chamber":"chamberOfCommerceAddress", "direccion chamber":"chamberOfCommerceAddress",
  "horarios chamber":"chamberOfCommerceHours",
  "valoración chamber":"chamberOfCommerceRating", "valoracion chamber":"chamberOfCommerceRating",
  "reseñas chamber":"chamberOfCommerceReviews", "resenas chamber":"chamberOfCommerceReviews",
  "servicios chamber":"chamberOfCommerceServices",
  "categorías chamber":"chamberOfCommerceCategories", "categorias chamber":"chamberOfCommerceCategories",
  "pagos chamber":"chamberOfCommercePayment", "empleados chamber":"chamberOfCommerceEmployees",
  "encabezado chamber":"chamberOfCommerceHeader",
  "detalle del encabezado":"chamberOfCommerceHeaderDetail",
  "similares chamber":"chamberOfCommerceSimilarSummary",
  "reseñas capturadas":"chamberOfCommerceReviewCount", "resenas capturadas":"chamberOfCommerceReviewCount",
  "última reseña chamber":"chamberOfCommerceReviewsLatest", "ultima resena chamber":"chamberOfCommerceReviewsLatest",
  "revisado chamber":"chamberOfCommerceCheckedAt"
};

function rowsFromCsv(text) {
  if (typeof Papa === "undefined") return null;
  let parsed;
  try {
    parsed = Papa.parse(text.trim(), { header: true, skipEmptyLines: true });
  } catch (e) { return null; }
  if (!parsed || !parsed.data || !parsed.data.length) return null;
  const rows = parsed.data.map(row => {
    const out = {};
    Object.entries(row).forEach(([k, v]) => {
      const key = CSV_FIELD_MAP[String(k).trim().toLowerCase()];
      if (key) out[key] = String(v == null ? "" : v).trim();
    });
    if (out.rating !== undefined) out.rating = parseFloat(String(out.rating).replace(",", ".")) || 0;
    if (out.reviews !== undefined) out.reviews = parseInt(String(out.reviews).replace(/[^\d]/g, ""), 10) || 0;
    return out;
  }).filter(r => r.name);
  return rows.length ? rows : null;
}

/* Arranque con datos demo */
loadData(DEMO, null);
