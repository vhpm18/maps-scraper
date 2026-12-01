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

function normalizeRecord(raw) {
  const rec = { ...raw };
  const st = classifyStatus(rec);
  return {
    ...rec,
    _status: st,
    _qual: qualify(rec, st),
    _webResults: parseWebResults(rec.webResults),
    _hours: hoursText(rec.hours),
    _kind: siteKind(rec.website)
  };
}

/** Registro limpio para hand-off: sin campos internos, webResults ya estructurado. */
function cleanRecord(rec) {
  const { _status, _qual, _webResults, _hours, _kind, ...clean } = rec;
  if (_webResults.length) clean.webResults = _webResults;
  if (_hours) clean.hours = Array.isArray(rec.hours) ? rec.hours : _hours;
  if (!clean.website && "website" in clean) clean.website = "";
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
    { name:"Café Mokka", rating:4.7, reviews:812, category:"Cafetería de especialidad", address:"Av. Rivera 2043, Pocitos", phone:"+598 2 622 4455", website:"https://cafemokka.uy", webStatus:"Activa", plusCode:"48V4+3X Montevideo", hours:"Lun–Vie 07:30–20:00 · Sáb 08:00–21:00 · Dom 09:00–14:00", mapsUrl:"https://maps.google.com/?cid=182294455", webResults:"Café Mokka — tueste de especialidad | https://cafemokka.uy | Tostamos en pequeñas series cada semana. Envíos en Montevideo.", scrapedAt:"2026-11-09T07:45:31Z" },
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
