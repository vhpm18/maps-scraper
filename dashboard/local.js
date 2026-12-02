/**
 * Maps Scraper · Ficha completa del local (local.js)
 *
 * Abre en pestaña nueva desde el botón #openFileBtn del dashboard, que deja el
 * registro limpio en localStorage["mapsScraper.selected"]. Recalcula la
 * calificación con normalizeRecord() y muestra: datos de la ficha, resultados
 * web, señales del sitio, herramientas de análisis externo, propuestas de
 * automatización y un prompt listo para un agente AI.
 *
 * Depende de dashboard-core.js (esc, hostOf, normalizeRecord, cleanRecord, fmt*).
 * Sin dependencias externas ni inline handlers.
 */

'use strict';

const el = id => document.getElementById(id);

const STORAGE_KEY = "mapsScraper.selected";

const SOCIAL_LABEL = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  whatsapp: "WhatsApp"
};

const CHECKLIST = [
  "title y meta description por página",
  "encabezados H1–H3 jerárquicos",
  "datos estructurados LocalBusiness (JSON-LD)",
  "Google Business Profile vinculado y con posts",
  "NAP consistente (nombre, dirección, teléfono)",
  "Core Web Vitals (LCP/INP/CLS)",
  "robots.txt + sitemap.xml"
];

/* ── Lectura del registro seleccionado ──────────────────────────────────── */
function readSelected() {
  let raw;
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    return null;
  }
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
}

/* ── Señales detectadas (heurística explicable) ─────────────────────────── */
function buildSignals(rec) {
  const out = [];
  const kind = rec._kind;

  if (kind === "none") {
    out.push({ cls: "signal-critical", text: "No tiene sitio web: solo presencia en Maps" });
  } else if (kind === "own") {
    out.push({ cls: "signal-ok", text: "Sitio propio: " + hostOf(rec.website) });
  } else {
    out.push({ cls: "signal-warn", text: "Usa " + (SOCIAL_LABEL[kind] || "una red social") + " como web (no controla el dominio)" });
  }

  if (/^http:\/\//i.test(String(rec.website || ""))) {
    out.push({ cls: "signal-warn", text: "Sitio sin HTTPS (http://)" });
  }

  const key = rec._status.key;
  if (key === "activa") {
    out.push({ cls: "signal-ok", text: "Sitio activo según el chequeo del scraper" });
  } else if (key !== "none") {
    out.push({ cls: "signal-critical", text: "Salud del sitio: " + rec._status.label });
  }

  return out;
}

/* ── Propuestas de automatización (derivadas de las señales) ────────────── */
function buildProposals(rec) {
  const out = [];
  const kind = rec._kind;
  const key = rec._status.key;
  const http = /^http:\/\//i.test(String(rec.website || ""));

  if (kind === "none") {
    out.push({ title: "Desarrollo de web propia (landing + SEO local)", desc: "automatización de reseñas y agenda (WhatsApp)" });
  }
  if (SOCIAL_LABEL[kind]) {
    out.push({ title: "Web propia con catálogo/servicios y captura de leads", desc: "puente de la bio de la red social a un formulario propio" });
  }
  if (http) {
    out.push({ title: "Migración a HTTPS", desc: "redirecciones 301 y HSTS" });
  }
  if (key === "http_403" || key === "cloudflare" || key === "http_err") {
    out.push({ title: "Auditoría de hosting/CDN/WAF", desc: "la web es invisible para crawlers (SEO afectado) · monitoreo de disponibilidad" });
  }
  if (key === "timeout" || key === "down") {
    out.push({ title: "Cambio de hosting + monitoreo de uptime", desc: "alertas automáticas cuando el sitio se cae" });
  }
  if (key === "activa" && kind === "own") {
    out.push({ title: "Chatbot de WhatsApp y atención automatizada", desc: "gestión automatizada de reseñas · SEO técnico con PageSpeed" });
  }
  if (rec.phone) {
    out.push({ title: "Agenda online + recordatorios automáticos", desc: "turnos y confirmaciones por WhatsApp con el teléfono del local" });
  }

  return out;
}

/* ── Prompt para un agente consultor ────────────────────────────────────── */
function buildPrompt(rec, signals) {
  const datos = JSON.stringify(cleanRecord(rec), null, 2);
  const senales = signals.length ? signals.map(s => "- " + s.text).join("\n") : "- (sin señales detectadas)";
  return [
    "Actúa como consultor de automatización para negocios locales.",
    "",
    "DATOS DEL LOCAL (export de Google Maps, sin modificar):",
    datos,
    "",
    "SEÑALES DETECTADAS POR EL SCRAPER:",
    senales,
    "",
    "Tareas:",
    "1. Diagnóstico: 3 viñetas breves usando SOLO los datos y las señales anteriores.",
    "2. Propuesta de automatización: canales, herramientas y alcance concretos para este negocio.",
    "3. Próximo paso: una acción concreta que el dueño pueda ejecutar esta semana.",
    "",
    "Reglas: máximo ~300 palabras, español profesional neutro, no inventes datos que no estén en el JSON ni en las señales. Si falta un dato, dilo explícitamente."
  ].join("\n");
}

/* ── Prospecto (marca manual compartida con el dashboard) ───────────────── */
function syncProspectButton(rec) {
  const btn = el("prospectBtn");
  if (!btn) return;
  btn.hidden = !rec;
  if (!rec) return;
  const on = !!rec._prospect;
  btn.textContent = on ? "◆ Prospecto · quitar" : "◆ Marcar como prospecto";
  btn.setAttribute("aria-pressed", String(on));
  btn.classList.toggle("on", on);
}

/* ── Chamber of Commerce: perfil capturado desde la extensión ───────────── */
function chamberBreadcrumb(rec) {
  const list = Array.isArray(rec.chamberOfCommerceBreadcrumbList) ? rec.chamberOfCommerceBreadcrumbList : [];
  if (!list.length) return rec.chamberOfCommerceBreadcrumb ? esc(rec.chamberOfCommerceBreadcrumb) : "";
  return list.map(item => item.url
    ? `<a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.name)}</a>`
    : esc(item.name)).join(' <span class="crumb-sep">›</span> ');
}

function chamberCard(rec) {
  if (!hasChamber(rec)) return "";
  const status = rec.chamberOfCommerceStatus || "Sin revisar";
  const ok = status === "Verificado";

  const rows = CHAMBER_FIELDS
    .filter(([, key]) => key !== "chamberOfCommerceBreadcrumb")
    .map(([label, key]) => {
      const value = key === "chamberOfCommerceCheckedAt" ? fmtDate(rec[key]) : String(rec[key] || "").trim();
      if (!value) return "";
      const display = key === "chamberOfCommerceWebsite"
        ? `<a href="${esc(value)}" target="_blank" rel="noopener">${esc(hostOf(value))}</a>`
        : esc(value);
      return `<dt>${esc(label)}</dt><dd>${display}</dd>`;
    }).join("");

  const breadcrumb = chamberBreadcrumb(rec);
  const profile = rec.chamberOfCommerceUrl
    ? `<a href="${esc(rec.chamberOfCommerceUrl)}" target="_blank" rel="noopener noreferrer">Ver perfil en Chamber ↗</a>`
    : "";
  const header = rec.chamberOfCommerceHeader
    ? `<section><h3>Encabezado del perfil</h3><p class="cd-text">${esc(rec.chamberOfCommerceHeader)}</p></section>`
    : "";
  const detail = rec.chamberOfCommerceHeaderDetail
    ? `<section><h3>Detalle del encabezado</h3><p class="cd-text">${esc(rec.chamberOfCommerceHeaderDetail)}</p></section>`
    : "";

  const similar = chamberSimilar(rec);
  const similarSection = similar.length
    ? `<section>
        <h3>Establecimientos parecidos (${similar.length})</h3>
        <ul class="similar-list">${similar.map(item => {
          const meta = [
            item.rating ? `★ ${item.rating}` : "",
            item.reviews ? `${item.reviews} reseñas` : "",
            item.phone || ""
          ].filter(Boolean).join(" · ");
          return `<li>
            ${item.url
              ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.name || hostOf(item.url))}</a>`
              : esc(item.name || "(sin nombre)")}
            ${meta ? `<span class="cd-meta">${esc(meta)}</span>` : ""}
            ${item.address ? `<span class="cd-addr">${esc(item.address)}</span>` : ""}
          </li>`;
        }).join("")}
      </ul>
    </section>`
    : (rec.chamberOfCommerceSimilarSummary
      ? `<section><h3>Establecimientos parecidos</h3><p class="cd-text">${esc(rec.chamberOfCommerceSimilarSummary)}</p></section>`
      : "");

  const reviews = chamberReviews(rec);
  const reviewsSection = reviews.length
    ? `<section>
        <h3>Reseñas capturadas (${reviews.length})${rec.chamberOfCommerceReviewsLatest ? ` · última ${esc(fmtDate(rec.chamberOfCommerceReviewsLatest))}` : ""}</h3>
        <ul class="review-list">${reviews.map(review => `
          <li>
            <div class="review-meta"><b>${esc(review.author || "Anónimo")}</b>${review.rating ? ` <span class="review-rating">★ ${esc(review.rating)}</span>` : ""}${[review.source, review.date || review.isoDate].filter(Boolean).length ? ` <span class="review-origin">${esc([review.source, review.date || review.isoDate].filter(Boolean).join(" · "))}</span>` : ""}</div>
            <p class="review-text">${esc(review.text || "")}</p>
            ${review.response ? `<p class="review-response"><b>Respuesta del negocio:</b> ${esc(review.response)}</p>` : ""}
          </li>`).join("")}
        </ul>
      </section>`
    : "";

  return `
    <section class="card chamber-card" aria-label="Chamber of Commerce">
      <h2>Chamber of Commerce
        <span class="pill ${ok ? "ok" : "warn"}"><i></i>${esc(status)}</span>
        ${rec.chamberOfCommerceRating ? `<span class="cd-head">★ ${esc(rec.chamberOfCommerceRating)}${rec.chamberOfCommerceReviews ? ` · ${esc(rec.chamberOfCommerceReviews)} reseñas` : ""}</span>` : ""}
      </h2>
      ${profile ? `<p class="cd-link">${profile}</p>` : ""}
      ${breadcrumb ? `<p class="crumbs">${breadcrumb}</p>` : ""}
      ${rows ? `<dl class="kv">${rows}</dl>` : `<p class="note">El perfil está marcado como «${esc(status)}» y no tiene datos capturados.</p>`}
      ${header}${detail}${similarSection}${reviewsSection}
    </section>`;
}

/* ── Render ─────────────────────────────────────────────────────────────── */
function fmtDate(v) {
  const s = String(v || "").trim();
  return s ? s.slice(0, 16).replace("T", " ") : "—";
}

function renderEmpty() {
  document.title = "Maps Scraper · Ficha del local";
  el("placeName").textContent = "Sin local seleccionado";
  el("placeSub").textContent = "";
  el("statusPill").hidden = true;
  el("scoreBadge").hidden = true;
  syncProspectButton(null);
  el("main").innerHTML = `
    <div class="empty">
      No hay un local seleccionado — abrilo desde la bandeja del dashboard.<br>
      <a href="./index.html">Volver al dashboard</a>
    </div>`;
}

function renderFicha(rec) {
  const name = rec.name || "Local sin nombre";
  document.title = name + " · Maps Scraper";

  el("placeName").textContent = name;
  el("placeSub").textContent = [rec.category, rec.address].filter(Boolean).join(" · ");

  const pill = el("statusPill");
  pill.hidden = false;
  pill.className = "pill " + rec._status.cls;
  pill.querySelector("span").textContent = rec._status.label;

  const badge = el("scoreBadge");
  badge.hidden = false;
  badge.className = "score-big s-" + rec._qual.band;
  badge.textContent = rec._qual.score + " / 92";
  syncProspectButton(rec);

  const signals = buildSignals(rec);
  const proposals = buildProposals(rec);

  const siteRow = rec.website
    ? `<a href="${esc(rec.website)}" target="_blank" rel="noopener">${esc(hostOf(rec.website))}</a>` +
      (rec._kind !== "own" ? ` · <span class="social-hint">red social</span>` : "")
    : "—";

  const webResults = rec._webResults.length
    ? `<ul class="webres">${rec._webResults.map(w => `
        <li>${w.url
          ? `<a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.title || hostOf(w.url))}</a>`
          : esc(w.title)}
          ${w.snippet ? `<span class="snippet">${esc(w.snippet)}</span>` : ""}</li>`).join("")}
      </ul>`
    : `<p class="note">El export no trae resultados web para este local.</p>`;

  const signalList = signals.length
    ? `<ul>${signals.map(s => `<li class="${s.cls}">${esc(s.text)}</li>`).join("")}</ul>`
    : `<p class="note">Sin señales: no hay web ni estado web registrados.</p>`;

  const toolsSection = rec.website
    ? `<section>
        <h3>Herramientas de análisis</h3>
        <div class="tools">
          <a class="btn" href="https://pagespeed.web.dev/analysis?url=${encodeURIComponent(rec.website)}&amp;hl=es" target="_blank" rel="noopener">PageSpeed Insights</a>
          <a class="btn" href="https://www.google.com/search?q=site%3A${encodeURIComponent(hostOf(rec.website))}" target="_blank" rel="noopener">Ver indexación (site:${esc(hostOf(rec.website))})</a>
          <a class="btn" href="${esc(rec.website)}" target="_blank" rel="noopener">Abrir web</a>
        </div>
        <p>El navegador no puede leer el HTML de la web por CORS; estas herramientas y el checklist completan el análisis on-page.</p>
      </section>`
    : "";

  const proposalList = proposals.length
    ? `<ul>${proposals.map(p => `<li><b>${esc(p.title)}</b> — ${esc(p.desc)}</li>`).join("")}</ul>`
    : `<p class="note">Sin propuestas heurísticas para este registro.</p>`;

  const mapsRow = rec.mapsUrl
    ? `<a href="${esc(rec.mapsUrl)}" target="_blank" rel="noopener">Abrir en Maps ↗</a>`
    : "—";

  el("main").innerHTML = `
    <div class="cols">
      <section class="card" aria-label="Ficha del local">
        <h2>Ficha del local</h2>
        <dl class="kv">
          <dt>Valoración</dt><dd><b>★ ${fmtRating(rec)}</b> (${fmtReviews(rec)} reseñas)</dd>
          <dt>Categoría</dt><dd>${esc(rec.category || "—")}</dd>
          <dt>Dirección</dt><dd>${esc(rec.address || "—")}</dd>
          <dt>Teléfono</dt><dd>${esc(rec.phone || "—")}</dd>
          <dt>Teléfonos adicionales</dt><dd>${esc(rec.additionalPhones || "—")}</dd>
          <dt>Emails públicos</dt><dd>${esc(rec.emails || "—")}</dd>
          <dt>Redes sociales</dt><dd>${esc(rec.socialProfiles || "—")}</dd>
          <dt>Sitio</dt><dd>${siteRow}</dd>
          <dt>Horarios</dt><dd>${esc(rec._hours || "—")}</dd>
          <dt>Plus Code</dt><dd>${esc(rec.plusCode || "—")}</dd>
          <dt>Fecha de captura</dt><dd>${esc(fmtDate(rec.scrapedAt))}</dd>
          <dt>URL de Maps</dt><dd>${mapsRow}</dd>
        </dl>
        <section>
          <h3>Resultados web (iframe rvN3ke)</h3>
          ${webResults}
        </section>
      </section>

      <section class="card" aria-label="Análisis del sitio y SEO">
        <h2>Análisis del sitio &amp; SEO</h2>

        <section>
          <h3>Señales detectadas</h3>
          ${signalList}
        </section>

        ${toolsSection}

        <section>
          <h3>Propuestas de automatización</h3>
          ${proposalList}
        </section>

        <section>
          <h3>Checklist on-page (verificación manual)</h3>
          <ul>${CHECKLIST.map(item => `<li>${esc(item)}</li>`).join("")}</ul>
        </section>

        <section>
          <div class="actions">
            <button class="btn violet" id="copyJsonBtn">Copiar JSON</button>
            <button class="btn" id="copyPromptBtn">Copiar prompt para agente AI</button>
            ${rec.mapsUrl ? `<a class="btn" href="${esc(rec.mapsUrl)}" target="_blank" rel="noopener">Abrir en Maps ↗</a>` : ""}
          </div>
        </section>
      </section>
    </div>
    ${chamberCard(rec)}`;

  el("copyJsonBtn").addEventListener("click", () => copyText(JSON.stringify(cleanRecord(rec), null, 2)));
  el("copyPromptBtn").addEventListener("click", () => copyText(buildPrompt(rec, signals)));
}

/* ── Copiar con feedback (clipboard API + fallback execCommand) ─────────── */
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

let toastTimer = null;
function showToast(msg) {
  const t = el("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
}

/* ── Arranque ───────────────────────────────────────────────────────────── */
let current = null;
const raw = readSelected();
if (raw) {
  current = normalizeRecord(raw);
  renderFicha(current);
} else {
  renderEmpty();
}

el("prospectBtn").addEventListener("click", () => {
  if (!current) return;
  const next = !current._prospect;
  if (!toggleProspect(current, next)) {
    showToast("No se pudo guardar la marca: el almacenamiento del navegador está lleno");
    return;
  }
  current._prospect = next;
  syncProspectButton(current);
  showToast(current._prospect
    ? `${current.name || "Local"} marcado como prospecto`
    : `${current.name || "Local"} ya no es prospecto`);
});
