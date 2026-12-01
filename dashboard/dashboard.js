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
  selected: null   // nombre del local seleccionado
};

const el = id => document.getElementById(id);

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
  state.records = results.map(normalizeRecord);
  state.meta = meta;
  state.selected = null;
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
  showToast(`Cargados ${state.records.length} locales`);
}

/* ── Filtros (chips) ────────────────────────────────────────────────────── */
function hasSignal(rec) {
  return !["activa", "none", "pending"].includes(rec._status.key);
}
function filterRecords() {
  switch (state.chip) {
    case "hot":    return state.records.filter(r => r._qual.band === "hot");
    case "signal": return state.records.filter(hasSignal);
    case "noweb":  return state.records.filter(r => !r.website);
    default:       return state.records.slice();
  }
}
function updateChipCounts() {
  const counts = {
    all: state.records.length,
    hot: state.records.filter(r => r._qual.band === "hot").length,
    signal: state.records.filter(hasSignal).length,
    noweb: state.records.filter(r => !r.website).length
  };
  Object.entries(counts).forEach(([k, v]) => {
    const n = document.querySelector(`.chip-n[data-n="${k}"]`);
    if (n) n.textContent = v;
  });
}

/* ── Render: feed ───────────────────────────────────────────────────────── */
function renderFeed() {
  const list = el("feedList");
  const rows = filterRecords().sort((a, b) => b._qual.score - a._qual.score);
  list.innerHTML = rows.map(rec => `
    <button class="item ${state.selected === rec.name ? "sel" : ""}" role="listitem" data-name="${esc(rec.name)}" aria-current="${state.selected === rec.name}">
      <span class="badge ${rec._qual.band}" aria-hidden="true">${rec._qual.band === "hot" ? "★" : rec._qual.band === "warm" ? "⚠" : "·"}</span>
      <span>
        <span class="t">${esc(rec.name)}</span>
        <span class="m">${esc(rec.category || "—")} · ${esc(shortAddr(rec.address))} — score ${rec._qual.score}: ${esc(shortWhy(rec))}</span>
        <span class="meta">★ ${fmtRating(rec)} · ${fmtReviews(rec)} reseñas · web ${rec.website ? (rec._status.cls === "ok" ? "✓" : "⚠ " + esc(rec._status.label)) : "—"} · tel ${rec.phone ? "✓" : "—"} · ${esc((rec.scrapedAt || "").slice(11, 16))}</span>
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

/* ── Render: panel de detalle ───────────────────────────────────────────── */
function renderPane() {
  const rec = state.records.find(r => r.name === state.selected) || null;
  const body = el("paneBody");
  el("paneName").textContent = rec ? rec.name : "—";
  const pill = el("paneStatus");
  pill.className = "pill " + (rec ? rec._status.cls : "");
  pill.querySelector("span").textContent = rec ? rec._status.label : "—";
  el("copyOneBtn").disabled = !rec;
  el("openFileBtn").disabled = !rec;
  el("mapsBtn").disabled = !rec || !rec.mapsUrl;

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

  body.innerHTML = `
    <dl class="kv">
      <dt>Valoración</dt><dd><b>★ ${fmtRating(rec)}</b> (${fmtReviews(rec)} reseñas)</dd>
      <dt>Categoría</dt><dd>${esc(rec.category || "—")}</dd>
      <dt>Dirección</dt><dd>${esc(rec.address || "—")}</dd>
      <dt>Teléfono</dt><dd>${rec.phone ? esc(rec.phone) : "—"}</dd>
      <dt>Sitio</dt><dd>${siteLabel}</dd>
      <dt>Horarios</dt><dd>${esc(rec._hours || "—")}</dd>
      <dt>Plus Code</dt><dd>${esc(rec.plusCode || "—")}</dd>
      <dt>Score</dt><dd><b class="s-${rec._qual.band}" style="font-family:var(--mono)">${rec._qual.score} / 92</b></dd>
    </dl>
    <div class="why">
      <span class="lbl">Por qué este score (heurística del dashboard)</span>
      ${why}
    </div>
    <div style="margin-bottom:6px;font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:var(--dim)">Resultados web (${rec._webResults.length ? rec._webResults.length : "ninguno"})</div>
    <ul style="list-style:none;margin-bottom:14px;font-size:12.5px;color:var(--muted)">${wr}</ul>
    <pre class="json" aria-label="Registro JSON del local">${esc(JSON.stringify(cleanRecord(rec), null, 2))}</pre>`;
}

/* ── Render: vista tabla ────────────────────────────────────────────────── */
function renderTable() {
  const rows = filterRecords().sort((a, b) => b._qual.score - a._qual.score);
  el("tableBody").innerHTML = rows.map(rec => `
    <tr data-name="${esc(rec.name)}">
      <td>${esc(rec.name)}</td>
      <td class="num">${fmtRating(rec)}</td>
      <td class="num">${fmtReviews(rec)}</td>
      <td>${esc(rec.category || "—")}</td>
      <td><span class="pill ${rec._status.cls}"><i></i>${esc(rec._status.label)}</span></td>
      <td class="site-cell">${rec.website ? esc(hostOf(rec.website)) : "—"}</td>
      <td class="site-cell">${rec.phone ? esc(rec.phone) : "—"}</td>
      <td>${esc(rec.address || "—")}</td>
    </tr>`).join("");
  el("tableEmpty").hidden = rows.length > 0;
}

/* ── Eventos ────────────────────────────────────────────────────────────── */
document.addEventListener("click", e => {
  const chip = e.target.closest(".chip");
  if (chip) {
    state.chip = chip.dataset.chip;
    document.querySelectorAll(".chip").forEach(c => c.classList.toggle("on", c === chip));
    renderFeed(); renderTable();
    return;
  }
  const item = e.target.closest(".item");
  if (item) {
    state.selected = state.selected === item.dataset.name ? null : item.dataset.name;
    renderFeed(); renderPane();
    return;
  }
  const trow = e.target.closest("#tableBody tr");
  if (trow) {
    state.selected = trow.dataset.name;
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
  const rec = state.records.find(r => r.name === state.selected);
  if (rec) copyText(JSON.stringify(cleanRecord(rec), null, 2));
});
el("copyAllBtn").addEventListener("click", () => {
  copyText(JSON.stringify(filterRecords().sort((a, b) => b._qual.score - a._qual.score).map(cleanRecord), null, 2));
});
el("mapsBtn").addEventListener("click", () => {
  const rec = state.records.find(r => r.name === state.selected);
  if (rec && rec.mapsUrl) window.open(rec.mapsUrl, "_blank", "noopener");
});

/* Ficha detallada en pestaña nueva (local.html lee el registro de localStorage) */
el("openFileBtn").addEventListener("click", () => {
  const rec = state.records.find(r => r.name === state.selected);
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
  "plus code":"plusCode", "horarios":"hours", "resultados web":"webResults",
  "url de maps":"mapsUrl", "fecha captura":"scrapedAt"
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
