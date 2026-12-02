/**
 * Maps Scraper · core compartido (dashboard-core.js)
 *
 * Normalización, limpieza y calificación de registros del export — usada por
 * dashboard.js (bandeja) y local.js (ficha detallada). Sin dependencias del DOM.
 *
 * Formatos aceptados: {schemaVersion, meta, results} o array plano.
 * Forma REAL del export (v1): rating/reviews como STRING (a veces ""), webStatus
 * con etiquetas en español ("Activa", "No tiene web", "Bloqueada (403)",
 * "Inactiva / Caída", "Timeout (Inactiva)", "Error HTTP: 521", …), hours string,
 * webResults string "title | … | url | snippet ;; …" potencialmente contaminado
 * con reglas CSS del iframe rvN3ke.
 */

'use strict';

const WEIGHTS = { hot: 70, warm: 55 };

const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));

/** rating/reviews llegan como string en exports reales; "" → null. */
function parseNum(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s) return null;
  const n = parseFloat(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

const fmtRating = rec => { const r = parseNum(rec.rating); return r == null ? "—" : r.toFixed(1); };
const fmtReviews = rec => { const n = parseNum(rec.reviews); return n == null ? 0 : n; };

const CSS_RULE_RE = /\{[^}]*\}/g;

/** webResults: string "t | … | url | snippet ;; …" (con basura CSS del iframe) o array de objetos. */
function parseWebResults(raw) {
  if (Array.isArray(raw)) {
    return raw.map(w => ({ title: w.title || "", url: w.url || "", snippet: w.snippet || "" })).filter(w => w.title || w.url);
  }
  if (!raw || typeof raw !== "string") return [];
  const chunks = raw.split(";;");
  const out = [];
  for (const chunk of chunks) {
    const parts = chunk.split("|")
      .map(p => p.replace(CSS_RULE_RE, "").trim())
      .filter(p => p && !/^\.[\w-]*$/.test(p)); // descarta selectores CSS sueltos
    if (!parts.length) continue;
    let url = "";
    const texts = [];
    for (const p of parts) {
      const m = p.match(/https?:\/\/[^\s]+/);
      if (m && !url) {
        url = m[0];
        const rest = p.replace(m[0], "").trim();
        if (rest && !/^\.[\w-]+$/.test(rest)) texts.push(rest); // descarta selectores CSS pegados a la URL
      } else {
        texts.push(p);
      }
    }
    const title = (texts.shift() || url || "").trim();
    if (!title && !url) continue;
    out.push({ title, url, snippet: texts.join(" · ") });
  }
  return out;
}

function hoursText(raw) {
  if (Array.isArray(raw)) return raw.join(" · ");
  return String(raw || "").trim();
}

/** Clasifica webStatus (etiquetas en español del service worker) en {key,label,cls}. */
function classifyStatus(rec) {
  const s = String(rec.webStatus || "").trim();
  const hasSite = !!rec.website;
  if (!hasSite || s.toLowerCase().includes("no tiene web")) return { key: "none",      label: "Sin sitio web",          cls: "dim"  };
  if (!s)                                                       return { key: "pending",   label: "Sin verificar",          cls: "dim"  };
  if (s.startsWith("Activa"))                                   return { key: "activa",    label: "Activa",                 cls: "ok"   };
  if (s.includes("403"))                                        return { key: "http_403",  label: "Bloqueada (403)",        cls: "err"  };
  if (s.includes("Cloudflare") || s.includes("WAF"))            return { key: "cloudflare",label: "Bloqueada (Cloudflare)", cls: "err"  };
  if (s.includes("Parking"))                                    return { key: "parking",   label: "Parking (Venta)",        cls: "warn" };
  if (s.toLowerCase().includes("timeout"))                      return { key: "timeout",   label: "Timeout (Inactiva)",     cls: "warn" };
  if (s.toLowerCase().includes("http"))                         return { key: "http_err",  label: s,                        cls: "err"  };
  if (s.includes("Caída") || s.toLowerCase().includes("inactiva")) return { key: "down",   label: "Inactiva / Caída",       cls: "err"  };
  return { key: "other", label: s, cls: "dim" };
}

/** Detecta si el "sitio web" es propio o una red social (señal clave para propuestas). */
function siteKind(url) {
  if (!url) return "none";
  let h = "";
  try { h = new URL(url).hostname.replace(/^www\./, ""); } catch { return "own"; }
  if (/instagram\.com$/.test(h)) return "instagram";
  if (/facebook\.com$/.test(h))  return "facebook";
  if (/linkedin\.com$/.test(h))  return "linkedin";
  if (/tiktok\.com$/.test(h))    return "tiktok";
  if (/wa\.me$/.test(h) || /whatsapp\.com$/.test(h)) return "whatsapp";
  return "own";
}

/** Score heurístico explicable (ver WEIGHTS): rating 30 + reseñas 30 + teléfono 12 + sitio 20. Máx 92. */
function qualify(rec, st) {
  const why = [];
  const r = parseNum(rec.rating);
  const rp = r == null ? 5 : r >= 4.8 ? 30 : r >= 4.5 ? 25 : r >= 4.0 ? 15 : 5;
  why.push(`Rating ${r == null ? "sin datos" : r.toFixed(1)} (+${rp})`);

  const n = parseNum(rec.reviews);
  const np = n == null ? 6 : n >= 1000 ? 30 : n >= 300 ? 22 : n >= 100 ? 14 : 6;
  why.push(`${n == null ? 0 : n} reseñas (+${np})`);

  const pp = rec.phone ? 12 : 0;
  why.push(rec.phone ? "Teléfono presente (+12)" : "Sin teléfono (+0)");

  const wp = st.key === "activa" ? 20 : st.key === "none" ? 0 : 8;
  why.push(st.key === "activa" ? "Sitio activo (+20)" : st.key === "none" ? "Sin sitio web (+0)" : `Sitio con problemas (+8)`);

  const score = rp + np + pp + wp;
  const band = score >= WEIGHTS.hot ? "hot" : score >= WEIGHTS.warm ? "warm" : "cold";
  return { score, band, why };
}

/* ── Prospectos (selección manual, persistida en el navegador) ──────────────
   El export no trae esta marca: es una decisión del usuario y sobrevive a
   recargas y a distintos exports porque la clave es estable (cid de Maps o
   nombre + dirección). */

const PROSPECTS_KEY = "mapsScraper.prospects";
// Bajas manuales: un local que el usuario desmarcó no vuelve a marcarse solo al
// recargar un export. Se guarda aparte para no contaminar el mapa de prospectos.
const PROSPECT_SKIPS_KEY = "mapsScraper.prospectSkips";

/** Identidad estable del local: el cid de Maps o, si falta, nombre + dirección. */
function prospectKey(rec) {
  const raw = String((rec && rec.mapsUrl) || "").trim();
  if (raw) {
    try {
      const url = new URL(raw);
      const cid = (url.searchParams.get("cid") || "").trim();
      if (cid) return "cid:" + cid;
      return (url.hostname + url.pathname).toLowerCase().replace(/\/+$/, "");
    } catch { /* URL rara: cae al nombre */ }
  }
  const name = String((rec && rec.name) || "").trim().toLowerCase();
  const addr = String((rec && rec.address) || "").trim().toLowerCase();
  return (name + " | " + addr).replace(/\s+/g, " ").slice(0, 300);
}

function readProspects() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROSPECTS_KEY) || "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

function writeProspects(map) {
  try { localStorage.setItem(PROSPECTS_KEY, JSON.stringify(map)); return true; }
  catch { return false; }
}

/** Bajas manuales: claves que no deben volver a marcarse automáticamente. */
function readProspectSkips() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROSPECT_SKIPS_KEY) || "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

function writeProspectSkips(map) {
  try { localStorage.setItem(PROSPECT_SKIPS_KEY, JSON.stringify(map)); return true; }
  catch { return false; }
}

/**
 * Marca o desmarca un local. Devuelve `true` solo si ambas escrituras
 * persistieron: si `localStorage` está lleno, el llamador tiene que avisar en
 * vez de mostrar un éxito que se pierde al recargar.
 */
function toggleProspect(rec, on) {
  const map = readProspects();
  const skips = readProspectSkips();
  const key = prospectKey(rec);
  if (on) {
    map[key] = { name: rec.name || "", address: rec.address || "", at: new Date().toISOString() };
    delete skips[key];
  } else {
    delete map[key];
    skips[key] = { at: new Date().toISOString() };
  }
  const okProspects = writeProspects(map);
  const okSkips = writeProspectSkips(skips);
  return okProspects && okSkips;
}

/**
 * Marca como prospectos los registros cargados que no tienen sitio web.
 * Devuelve cuántos se agregaron: los que ya estaban marcados o los que el
 * usuario dio de baja a mano no cuentan. Devuelve `-1` si no se pudo escribir.
 * Con `{ force: true }` (acción explícita del usuario) las bajas se revierten.
 */
function markProspectsWithoutWebsite(records, opts) {
  const force = !!(opts && opts.force);
  const map = readProspects();
  const skips = readProspectSkips();
  const at = new Date().toISOString();
  let added = 0;
  let skipsChanged = 0;
  for (const rec of records || []) {
    if (!rec || rec.website) continue;
    if (!String(rec.name || "").trim()) continue;   // sin nombre la clave sería basura (" | ")
    const key = prospectKey(rec);
    if (!key || map[key]) continue;
    if (skips[key]) {
      if (!force) continue;                         // respeta la baja manual
      delete skips[key];
      skipsChanged += 1;
    }
    map[key] = { name: rec.name || "", address: rec.address || "", at };
    added += 1;
  }
  const okProspects = added ? writeProspects(map) : true;
  const okSkips = skipsChanged ? writeProspectSkips(skips) : true;
  if (!okProspects || !okSkips) return -1;
  return added;
}

/** "1 local" / "24 locales": evita textos como "1 prospectos". */
function pluralCount(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * Foto del estado de prospectos de un conjunto de registros. Sirve para que la
 * interfaz diga la verdad completa: cuántos no tienen web, cuántos quedaron
 * marcados y cuántos quedan afuera por una baja manual. Sin esto, un marcado
 * que no cuadra con el total se ve como un número misterioso.
 */
function prospectStats(records) {
  const map = readProspects();
  const skips = readProspectSkips();
  const seen = new Set();
  const seenAll = new Set();
  let withoutWebsite = 0;
  let marked = 0;
  let markedTotal = 0;
  let skipped = 0;
  for (const rec of records || []) {
    if (!rec) continue;
    // `markedTotal` cuenta todo local marcado del conjunto cargado, tenga sitio
    // o no. El badge del popup lista exactamente eso, y las marcas que vienen de
    // un archivo exportado por el dashboard incluyen locales con sitio: sin este
    // número la nota diría 24 mientras el badge mostraba 32.
    const key = prospectKey(rec);
    if (key && !seenAll.has(key)) {
      seenAll.add(key);
      if (map[key]) markedTotal += 1;
    }
    if (rec.website) continue;
    if (!String(rec.name || "").trim()) continue;
    if (!key || seen.has(key)) continue;   // un local repetido cuenta una vez
    seen.add(key);
    withoutWebsite += 1;
    if (map[key]) marked += 1;
    else if (skips[key]) skipped += 1;
  }
  return { withoutWebsite, marked, markedTotal, skipped };
}

/**
 * Adopta las marcas `prospect: true` que trae un archivo (export de otra
 * sesión, del dashboard o de la extensión). Revierte la baja manual de esas
 * claves: si el archivo dice que son prospectos, mandan.
 * Devuelve cuántas claves nuevas agregó, o `-1` si no se pudo persistir.
 */
function adoptProspectFlags(records) {
  const map = readProspects();
  const skips = readProspectSkips();
  const at = new Date().toISOString();
  let added = 0;
  for (const rec of records || []) {
    if (!rec || rec.prospect !== true) continue;
    if (!String(rec.name || "").trim()) continue;
    const key = prospectKey(rec);
    if (!key || map[key]) continue;
    map[key] = { name: rec.name || "", address: rec.address || "", at };
    delete skips[key];
    added += 1;
  }
  if (added) {
    if (!writeProspects(map) || !writeProspectSkips(skips)) return -1;
  }
  return added;
}

/* ── Chamber of Commerce: campos publicados en la ficha del perfil ────────── */

const CHAMBER_FIELDS = [
  ["Categoría", "chamberOfCommerceCategory"],
  ["Dirección", "chamberOfCommerceAddress"],
  ["Teléfono", "chamberOfCommercePhone"],
  ["Email", "chamberOfCommerceEmail"],
  ["Web", "chamberOfCommerceWebsite"],
  ["Horarios", "chamberOfCommerceHours"],
  ["Valoración", "chamberOfCommerceRating"],
  ["Reseñas publicadas", "chamberOfCommerceReviews"],
  ["Empleados", "chamberOfCommerceEmployees"],
  ["Pagos", "chamberOfCommercePayment"],
  ["Servicios", "chamberOfCommerceServices"],
  ["Categorías", "chamberOfCommerceCategories"],
  ["Ruta del directorio", "chamberOfCommerceBreadcrumb"],
  ["Revisado", "chamberOfCommerceCheckedAt"]
];

function chamberReviews(rec) {
  return Array.isArray(rec && rec.chamberOfCommerceReviewList) ? rec.chamberOfCommerceReviewList : [];
}

function chamberSimilar(rec) {
  return Array.isArray(rec && rec.chamberOfCommerceSimilarList) ? rec.chamberOfCommerceSimilarList : [];
}

/** ¿La ficha tiene algún dato del perfil de Chamber? */
function hasChamber(rec) {
  if (!rec) return false;
  if (rec.chamberOfCommerceStatus) return true;
  if (CHAMBER_FIELDS.some(([, key]) => rec[key])) return true;
  return !!(rec.chamberOfCommerceHeader || rec.chamberOfCommerceHeaderDetail ||
    rec.chamberOfCommerceSimilarSummary || chamberReviews(rec).length || chamberSimilar(rec).length);
}

function normalizeRecord(raw, prospects) {
  const rec = { ...raw };
  delete rec.prospect; // la marca vive en el store, no en el registro de entrada
  const st = classifyStatus(rec);
  const map = prospects || readProspects();
  return {
    ...rec,
    _status: st,
    _qual: qualify(rec, st),
    _webResults: parseWebResults(rec.webResults),
    _hours: hoursText(rec.hours),
    _kind: siteKind(rec.website),
    _prospect: Object.hasOwn(map, prospectKey(rec))
  };
}

/** Registro limpio para hand-off: sin campos internos, webResults ya estructurado. */
function cleanRecord(rec) {
  const { _id, _status, _qual, _webResults, _hours, _kind, _prospect, ...clean } = rec;
  if (_webResults.length) clean.webResults = _webResults;
  if (_hours) clean.hours = Array.isArray(rec.hours) ? rec.hours : _hours;
  if (!clean.website && "website" in clean) clean.website = "";
  if (_prospect) clean.prospect = true;
  return clean;
}

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } }

/** Fuente legible para el metaLine: query de /maps/search/, place, o hostname. */
function prettySource(src) {
  try {
    const u = new URL(src, location.href);
    const q = (u.pathname.match(/\/maps\/search\/([^/]+)/) || [])[1];
    if (q) return decodeURIComponent(q).replace(/\+/g, " ").slice(0, 60);
    const p = (u.pathname.match(/\/maps\/place\/([^/]+)/) || [])[1];
    if (p) return decodeURIComponent(p).replace(/\+/g, " ").slice(0, 60);
    return u.hostname.replace(/^www\./, "");
  } catch { return String(src || "").slice(0, 60); }
}

/* ── Datos demo (misma forma que un export real) ─────────────────────────── */
const DEMO = {
  schemaVersion: 1,
  meta: { source: "https://www.google.com/maps/search/cafeter%C3%ADas+de+especialidad+Montevideo", scrapedAt: "2026-11-09T07:51:10Z", count: 16, generator: "maps-scraper 1.0.0" },
  results: [
    { name:"Café Mokka", rating:4.7, reviews:812, category:"Cafetería de especialidad", address:"Av. Rivera 2043, Pocitos", phone:"+598 2 622 4455", website:"https://cafemokka.uy", webStatus:"Activa", plusCode:"48V4+3X Montevideo", hours:"Lun–Vie 07:30–20:00 · Sáb 08:00–21:00 · Dom 09:00–14:00", mapsUrl:"https://maps.google.com/?cid=182294455", webResults:"Café Mokka — tueste de especialidad | https://cafemokka.uy | Tostamos en pequeñas series cada semana. Envíos en Montevideo.", scrapedAt:"2026-11-09T07:45:31Z",
      // Ficha de Chamber capturada desde el perfil (así se ve el bloque completo).
      chamberOfCommerceStatus: "Verificado",
      chamberOfCommerceUrl: "https://www.chamberofcommerce.com/business-directory/uruguay/montevideo/coffee-shop/182294455-cafe-mokka",
      chamberOfCommerceCategory: "Coffee Shop",
      chamberOfCommerceDescription: "Cafetería de especialidad con tueste propio. Granos de origen, métodos filtrados y venta para llevar.",
      chamberOfCommerceEmail: "hola@cafemokka.uy",
      chamberOfCommercePhone: "+598 2 622 4455",
      chamberOfCommerceWebsite: "https://cafemokka.uy",
      chamberOfCommerceAddress: "Av. Rivera 2043, Montevideo 11200",
      chamberOfCommerceHours: "Mon-Fri 7:30 AM-8:00 PM; Sat 8:00 AM-9:00 PM; Sun 9:00 AM-2:00 PM",
      chamberOfCommerceRating: "4.7",
      chamberOfCommerceReviews: "812",
      chamberOfCommerceServices: "Tueste propio; Venta de café en grano; Cursos de barismo",
      chamberOfCommerceCategories: "Coffee Shops; Cafes; Coffee & Espresso Restaurants",
      chamberOfCommercePayment: "Cash; Visa; Mastercard",
      chamberOfCommerceEmployees: "12",
      chamberOfCommerceHeader: "Café Mokka Coffee Shop 4.7 out of 5 stars (812 reviews) CALL DIRECTIONS VISIT WEBSITE",
      chamberOfCommerceHeaderDetail: "Contact Info +598 2 622 4455 hola@cafemokka.uy Av. Rivera 2043, Montevideo 11200 Open Now · Closes 8:00 PM",
      chamberOfCommerceSimilarList: [
        { name:"Bruma Coffee", url:"https://www.chamberofcommerce.com/business-directory/uruguay/montevideo/coffee-shop/993812774-bruma-coffee", address:"Bvar. España 2312, Montevideo 11300", phone:"+598 2 710 8890", rating:"4.5", reviews:"431" },
        { name:"La Pausa Café", url:"https://www.chamberofcommerce.com/business-directory/uruguay/montevideo/coffee-shop/221843606-la-pausa-cafe", address:"Juan Benito Blanco 890, Montevideo 11300", phone:"+598 2 712 0433", rating:"4.6", reviews:"538" }
      ],
      chamberOfCommerceSimilarCount: 2,
      chamberOfCommerceSimilarSummary: "Bruma Coffee (4.5, 431 res.) | La Pausa Café (4.6, 538 res.)",
      chamberOfCommerceReviewList: [
        { author:"Lucía Fernández", date:"Mar 29th, 2026", isoDate:"2026-03-29", source:"Google", rating:"5", text:"El flat white más consistente de Pocitos. El tueste se nota fresco y el equipo sabe explicar cada origen.", response:"¡Gracias, Lucía! Nos alegra que disfrutes el flat white." },
        { author:"Martín Silva", date:"Feb 14th, 2026", isoDate:"2026-02-14", source:"Google", rating:"4", text:"Buen café y ambiente tranquilo para trabajar. Le falta un poco más de enchufes en la barra.", response:"" }
      ],
      chamberOfCommerceReviewCount: 2,
      chamberOfCommerceReviewsLatest: "2026-03-29",
      chamberOfCommerceCheckedAt: "2026-11-09T07:52:00Z",
      chamberOfCommerceBreadcrumb: "Home > Business Directory > Uruguay > Montevideo > Coffee Shop > Café Mokka",
      chamberOfCommerceBreadcrumbList: [
        { position:1, name:"Home", url:"https://www.chamberofcommerce.com" },
        { position:2, name:"Business Directory", url:"https://www.chamberofcommerce.com/business-directory" },
        { position:3, name:"Uruguay", url:"https://www.chamberofcommerce.com/business-directory/uruguay" },
        { position:4, name:"Montevideo", url:"https://www.chamberofcommerce.com/business-directory/uruguay/montevideo" },
        { position:5, name:"Coffee Shop", url:"https://www.chamberofcommerce.com/business-directory/uruguay/montevideo/coffee-shop" },
        { position:6, name:"Café Mokka", url:"https://www.chamberofcommerce.com/business-directory/uruguay/montevideo/coffee-shop/182294455-cafe-mokka" }
      ]
    },
    { name:"Bruma Coffee", rating:4.5, reviews:431, category:"Cafetería de especialidad", address:"Bvar. España 2312, Pocitos", phone:"+598 2 710 8890", website:"https://brumacoffee.uy", webStatus:"Activa", plusCode:"48G8+2Q Montevideo", hours:"Lun–Sáb 08:00–19:00 · Dom cerrado", mapsUrl:"https://maps.google.com/?cid=993812774", webResults:"", scrapedAt:"2026-11-09T07:45:52Z" },
    { name:"Tostado Bar", rating:4.8, reviews:1204, category:"Cafetería de especialidad", address:"Guayabos 1580, Cordón", phone:"099 611 223", website:"https://tostadobar.uy", webStatus:"Activa", plusCode:"48M9+VF Montevideo", hours:"Todos los días 08:00–22:00", mapsUrl:"https://maps.google.com/?cid=447120938", webResults:"Tostado Bar · menú y reservas | https://tostadobar.uy/menu | Brunch todo el día, flat whites y V60.", scrapedAt:"2026-11-09T07:46:14Z" },
    { name:"Grano Fino", rating:4.2, reviews:167, category:"Cafetería", address:"Canelones 2210, Cordón", phone:"", website:"", webStatus:"No tiene web", plusCode:"48M7+9K Montevideo", hours:"Lun–Vie 07:00–18:00", mapsUrl:"https://maps.google.com/?cid=662913480", webResults:"", scrapedAt:"2026-11-09T07:46:37Z" },
    { name:"La Pausa Café", rating:4.6, reviews:538, category:"Cafetería", address:"Juan Benito Blanco 890, Punta Carretas", phone:"+598 2 712 0433", website:"https://lapausa.uy", webStatus:"Activa", plusCode:"48CQ+JM Montevideo", hours:"Lun–Vie 08:00–20:00 · Sáb–Dom 09:00–20:00", mapsUrl:"https://maps.google.com/?cid=221843606", webResults:"", scrapedAt:"2026-11-09T07:46:59Z" },
    { name:"Café Brasco", rating:4.9, reviews:2043, category:"Cafetería de especialidad", address:"Sarandí 678, Ciudad Vieja", phone:"+598 2 916 5522", website:"https://cafebrasco.uy", webStatus:"Activa", plusCode:"47WX+RH Montevideo", hours:"Todos los días 07:30–21:00", mapsUrl:"https://maps.google.com/?cid=517720146", webResults:"Café Brasco — historia y tienda | https://cafebrasco.uy | Desde 1998 en Ciudad Vieja.", scrapedAt:"2026-11-09T07:47:22Z" },
    { name:"Molino Café", rating:3.9, reviews:94, category:"Panadería & café", address:"Av. Italia 4102, Carrasco", phone:"094 302 778", website:"http://molinocafe.uy", webStatus:"Error HTTP: 521", plusCode:"48WR+PD Montevideo", hours:"Lun–Sáb 06:30–19:00", mapsUrl:"https://maps.google.com/?cid=774902313", webResults:"", scrapedAt:"2026-11-09T07:47:44Z" },
    { name:"El Farolito Café", rating:4.4, reviews:322, category:"Cafetería", address:"Gabriel Pereira 2611, Parque Rodó", phone:"+598 2 711 9081", website:"https://elfarolito.uy", webStatus:"Activa", plusCode:"48FJ+3L Montevideo", hours:"Lun–Sáb 08:30–20:00 · Dom cerrado", mapsUrl:"https://maps.google.com/?cid=190227485", webResults:"", scrapedAt:"2026-11-09T07:48:07Z" },
    { name:"Panadería Susana", rating:4.1, reviews:742, category:"Panadería & café", address:"Av. 8 de Octubre 2745, La Blanqueada", phone:"098 144 520", website:"https://panaderiasusana.com", webStatus:"Bloqueada (403)", plusCode:"48PV+2T Montevideo", hours:"Todos los días 06:00–20:30", mapsUrl:"https://maps.google.com/?cid=308541972", webResults:"", scrapedAt:"2026-11-09T07:48:29Z" },
    { name:"Barista Sur", rating:4.7, reviews:689, category:"Tostador de café", address:"Libertad 1930, Barrio Sur", phone:"092 855 401", website:"https://baristasur.uy", webStatus:"Activa", plusCode:"48HR+7N Montevideo", hours:"Lun–Vie 08:00–19:00 · Sáb 09:00–15:00", mapsUrl:"https://maps.google.com/?cid=641809357", webResults:"Barista Sur — cursos de barismo | https://baristasur.uy/cursos | Cursos SCA y venta de equipos.", scrapedAt:"2026-11-09T07:48:52Z" },
    { name:"Café del Museo", rating:4.3, reviews:251, category:"Brunch & café", address:"Ejido 1325, Centro", phone:"", website:"https://cafedelmuseo.uy", webStatus:"Bloqueada (Cloudflare/WAF)", plusCode:"48L3+6C Montevideo", hours:"Mar–Dom 09:00–18:00", mapsUrl:"https://maps.google.com/?cid=815294660", webResults:"", scrapedAt:"2026-11-09T07:49:15Z" },
    { name:"DeOtroCafé", rating:"4.6", reviews:"971", category:"Cafetería de especialidad", address:"Roosevelt 1998, Pocitos", phone:"+598 2 628 3377", website:"https://www.instagram.com/deotrocafe/", webStatus:"Activa", plusCode:"48F5+WS Montevideo", hours:"Todos los días 08:00–21:00", mapsUrl:"https://maps.google.com/?cid=273061948", webResults:"DeOtroCafé — specialty coffee | https://deotrocafe.uy | Tueste propio, leche vegetal sin cargo.", scrapedAt:"2026-11-09T07:49:38Z" },
    { name:"La Cantera Bakery", rating:"4.0", reviews:"138", category:"Panadería & café", address:"Luis Alberto de Herrera 3488, Tres Cruces", phone:"096 220 118", website:"https://lacanterabakery.uy", webStatus:"Timeout (Inactiva)", plusCode:"48NQ+BB Montevideo", hours:"Lun–Sáb 07:00–19:30", mapsUrl:"https://maps.google.com/?cid=507391224", webResults:"", scrapedAt:"2026-11-09T07:50:01Z" },
    { name:"Alma Brunch Café", rating:"4.8", reviews:"556", category:"Brunch & café", address:"Chucarro 1245, Punta Carretas", phone:"099 731 264", website:"https://almabrunch.uy", webStatus:"Activa", plusCode:"48CJ+9D Montevideo", hours:"Sáb–Dom 09:00–16:00 · Lun–Vie cerrado", mapsUrl:"https://maps.google.com/?cid=932715880", webResults:"", scrapedAt:"2026-11-09T07:50:24Z" },
    { name:"Tostaduría Vieja Escuela", rating:"4.5", reviews:"410", category:"Tostador de café", address:"Convención 1434, Aguada", phone:"+598 2 032 6677", website:"https://viejaescuela.uy", webStatus:"Inactiva / Caída", plusCode:"48QK+5H Montevideo", hours:"Lun–Vie 08:00–18:00", mapsUrl:"https://maps.google.com/?cid=128460973", webResults:"Vieja Escuela — tueste a la vista | https://viejaescuela.uy | Suscripciones de café mensual.", scrapedAt:"2026-11-09T07:50:47Z" },
    { name:"Punto Café", rating:"", reviews:"", category:"Cafetería", address:"Bulevar España 1244, Cordón", phone:"097 402 551", website:"https://puntocafe.uy", webStatus:"Activa", plusCode:"48MH+8P Montevideo", hours:"Lun–Sáb 07:30–20:00 · Dom 09:00–13:00", mapsUrl:"https://maps.google.com/?cid=365802917", webResults:"", scrapedAt:"2026-11-09T07:51:10Z" }
  ]
};
