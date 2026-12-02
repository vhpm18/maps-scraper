/**
 * Maps Scraper - Background Service Worker (background.js)
 * Version: 1.2.0
 * 
 * Responsabilidades:
 *   - Mantener resultados, estado de ejecución y progreso de lotes de búsquedas.
 *   - Verificar sitios y recopilar contactos públicos cuando la opción está activa.
 *   - Actualizar badges.
 */

let scrapedData = [];
let isScraping = false;
let scrapeBatch = null;
let batchStarting = false;
const BATCH_STORAGE_KEY = "activeScrapeBatch";
const SCRAPED_DATA_STORAGE_KEY = "scrapedData";
let scrapedDataPersistence = Promise.resolve();
const batchInitialization = chrome.storage.session.get([BATCH_STORAGE_KEY, SCRAPED_DATA_STORAGE_KEY]).then((state) => {
  scrapeBatch = state[BATCH_STORAGE_KEY] || null;
  scrapedData = Array.isArray(state[SCRAPED_DATA_STORAGE_KEY]) ? state[SCRAPED_DATA_STORAGE_KEY] : [];
  isScraping = Boolean(scrapeBatch);
}).catch((error) => {
  console.error("[Maps Scraper BG] No se pudo recuperar el estado de sesión:", error);
});

function persistScrapedData() {
  const snapshot = structuredClone(scrapedData);
  const previousWrite = scrapedDataPersistence;
  let releaseWrite;
  scrapedDataPersistence = new Promise((resolve) => {
    releaseWrite = resolve;
  });
  return previousWrite
    .then(() => chrome.storage.session.set({ [SCRAPED_DATA_STORAGE_KEY]: snapshot }))
    .finally(() => releaseWrite());
}

/* ── Importación de un export JSON ──────────────────────────────────────── */
const MAX_IMPORTED_RECORDS = 20000;
const IMPORTED_BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const IMPORTED_MAX_DEPTH = 6;
const IMPORTED_MAX_STRING = 20000;
const IMPORTED_MAX_ARRAY = 500;

/**
 * Copia un registro importado dejando solo valores planos (texto, número,
 * booleano, arrays y objetos anidados acotados) y descartando claves que
 * podrían contaminar prototipos cuando el JSON viene de un archivo externo.
 */
function sanitizeImportedRecord(value, depth = 0) {
  if (depth > IMPORTED_MAX_DEPTH) return null;
  if (Array.isArray(value)) {
    return value.slice(0, IMPORTED_MAX_ARRAY).map((item) => sanitizeImportedRecord(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const clean = {};
    for (const [key, item] of Object.entries(value)) {
      if (IMPORTED_BLOCKED_KEYS.has(key)) continue;
      const sanitized = sanitizeImportedRecord(item, depth + 1);
      if (sanitized !== null) clean[key] = sanitized;
    }
    return clean;
  }
  if (typeof value === "string") return value.slice(0, IMPORTED_MAX_STRING);
  if (typeof value === "number" || typeof value === "boolean") return value;
  return null;
}

/**
 * Sanea la lista del archivo y descarta lo que no parece un local.
 * Ojo: `.map(sanitizeImportedRecord)` pasaría el índice como `depth` y tiraría
 * todo después del séptimo registro; la flecha explícita es obligatoria.
 */
function sanitizeImportedRecords(list) {
  return list
    .map((record) => sanitizeImportedRecord(record))
    .filter((record) => record && (record.name || record.mapsUrl));
}

/* ── Chamber of Commerce: búsqueda de perfiles ──────────────────────────── */
const CHAMBER_ORIGIN = "https://www.chamberofcommerce.com/";
const US_STATE_NAMES = new Map([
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

function buildChamberSearchUrl(name, address) {
  const url = new URL("https://www.chamberofcommerce.com/search/businesssearch");
  url.searchParams.set("what", name);
  const tail = String(address || "").split(",").at(-1)?.trim()
    .replace(/\s+\d{5}(?:-\d{4})?$/, "") || "";
  const stateName = US_STATE_NAMES.get(tail.toUpperCase());
  if (stateName) url.searchParams.set("cityId", `, ${stateName}`);
  return url.href;
}

function buildChamberHumanUrl(name, address) {
  const url = new URL("https://www.chamberofcommerce.com/search");
  url.searchParams.set("what", name);
  const parts = String(address || "").split(",").map((part) => part.trim()).filter(Boolean);
  const where = parts.slice(-2).join(", ");
  if (where) url.searchParams.set("where", where);
  return url.href;
}

function chamberProfileUrl(slug) {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)*$/i.test(slug)) {
    return null;
  }
  try {
    const url = new URL(slug, CHAMBER_ORIGIN);
    return url.origin === "https://www.chamberofcommerce.com" ? url.href : null;
  } catch {
    return null;
  }
}

function chamberPlacesFromPayload(payload) {
  let list = [];
  if (Array.isArray(payload?.result?.result)) list = payload.result.result;
  else if (Array.isArray(payload?.results)) list = payload.results;
  else if (Array.isArray(payload)) list = payload;
  else if (payload && typeof payload === "object") {
    list = Object.entries(payload)
      .filter(([key, value]) => /^\d+$/.test(key) && value && typeof value === "object")
      .map(([, value]) => value);
  }
  const seen = new Set();
  const places = [];
  for (const place of list) {
    if (!place || place.type !== "place" || typeof place.name !== "string" || !place.name.trim()) continue;
    const url = chamberProfileUrl(place.slug);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    places.push({ name: place.name.trim(), address: String(place.address || "").trim(), url });
  }
  return places;
}

function normalizeChamberName(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function chamberMatchScore(place, record) {
  const name = String(place.name || "").toLowerCase();
  const address = String(place.address || "").toLowerCase();
  const queryName = String(record.name || "").trim().toLowerCase();
  const queryAddress = String(record.address || "");
  const tokens = queryName.split(/[^a-z0-9]+/).filter((token) => token.length > 1);
  const exactName = normalizeChamberName(place.name) === normalizeChamberName(record.name)
    && normalizeChamberName(record.name) !== "";

  let score = exactName ? 100 : 0;
  for (const token of tokens) if (name.includes(token)) score += 3;

  const zip = (queryAddress.match(/\b\d{5}(?:-\d{4})?\b/) || [])[0];
  if (zip && address.includes(zip)) score += 20;

  const city = queryAddress.split(",").at(-2)?.trim().toLowerCase();
  if (city && city.length > 2 && address.includes(city)) score += 10;

  const streetNumber = (queryAddress.trim().match(/^\d+/) || [])[0];
  if (streetNumber && address.includes(streetNumber)) score += 5;

  return score;
}

function sortChamberPlaces(places, record) {
  const scored = places
    .map((place) => ({ place, score: chamberMatchScore(place, record || {}) }))
    .sort((a, b) => b.score - a.score);
  // Chamber devuelve negocios de la misma categoría. Si hay coincidencias
  // exactas de nombre, mostramos solo esas; si no, mantenemos todo ordenado.
  const exact = scored.filter((entry) => entry.score >= 100);
  return (exact.length ? exact : scored).map((entry) => entry.place);
}

// --- Ficha del perfil ------------------------------------------------------
// Se inyecta en la pestaña del perfil, así que no puede referenciar nada de
// este archivo: lee el texto visible, los enlaces tel:/mailto:/externos y la
// dirección que Chamber pasa al enlace de Google Maps.

function extractChamberProfileFromPage(profileUrl) {
  const inline = (value) => String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
  const splitLines = (value) => String(value == null ? "" : value)
    .split(/\r?\n+/)
    .map((line) => inline(line))
    .filter(Boolean);
  const cut = (value, max) => inline(value).slice(0, max);

  if (!document || !document.body) return { ok: false, reason: "empty" };

  const title = inline(document.title);
  const heading = document.querySelector("h1");
  const raw = document.body.innerText || "";
  if (/^just a moment/i.test(title) || !heading || raw.length < 500) {
    return { ok: false, reason: "not-ready" };
  }

  const lines = splitLines(raw);
  if (lines.length < 20) return { ok: false, reason: "not-ready" };

  const name = inline(heading.innerText || heading.textContent) || inline(title.split(/\s+in\s+/)[0]);

  const normalizeLabel = (value) => inline(value)
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Líneas que cierran la sección en curso. Las pestañas internas del perfil
  // ("About", "Hours", "Details", "Reviews") también aparecen como etiquetas.
  const STOP = [
    "contact info", "products", "services", "brands", "languages", "payment methods",
    "hours", "related categories", "questions answers", "chamber rating",
    "ratings and reviews", "overall rating", "write a review", "details", "reviews"
  ];

  const isStop = (line) => {
    const label = normalizeLabel(line);
    if (!label) return true;
    if (label.includes(" near me")) return true;
    return STOP.some((stop) => label === stop || label.startsWith(`${stop} `));
  };

  const sectionBody = (start, maxLines) => {
    let end = start;
    const limit = Math.min(lines.length, start + (maxLines || 120));
    while (end < limit && !isStop(lines[end])) end += 1;
    return lines.slice(start, end);
  };

  const findExact = (label) => {
    for (let i = 0; i < lines.length; i += 1) {
      if (normalizeLabel(lines[i]) === label) return i;
    }
    return -1;
  };

  const readList = (label, maxItems) => {
    const index = findExact(label);
    if (index < 0) return [];
    return sectionBody(index + 1, maxItems + 5)
      .map((line) => cut(line, 140))
      .filter((line) => line.length > 1)
      .slice(0, maxItems);
  };

  const DAY = /^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;
  const readHours = () => {
    for (let i = 0; i < lines.length; i += 1) {
      if (normalizeLabel(lines[i]) !== "hours") continue;
      const body = sectionBody(i + 1, 40);
      const entries = [];
      for (let j = 0; j < body.length; j += 1) {
        const match = body[j].match(DAY);
        if (!match) continue;
        let value = inline(body[j].slice(match[1].length)).replace(/^[:\s]+/, "");
        if (!value && j + 1 < body.length) {
          value = inline(body[j + 1]).replace(/^[:\s]+/, "");
          j += 1;
        }
        if (value) entries.push(`${match[1]}: ${value}`);
      }
      if (entries.length >= 2) return cut(entries.join("; "), 600);
    }
    return "";
  };

  const aboutIndex = (() => {
    for (let i = 0; i < lines.length; i += 1) {
      const label = normalizeLabel(lines[i]);
      if (label === normalizeLabel(`about ${name}`)) return i;
      if (label === "about" && normalizeLabel(lines[i + 1] || "") === normalizeLabel(name)) return i + 1;
    }
    return -1;
  })();

  let category = "";
  try {
    const target = new URL(profileUrl);
    const segments = target.pathname.split("/").filter(Boolean);
    if (segments[0] === "business-directory" && segments.length >= 4) {
      const wanted = `/${segments.slice(0, -1).join("/")}`;
      for (const link of document.querySelectorAll("a[href]")) {
        let href;
        try {
          href = new URL(link.getAttribute("href"), target.origin);
        } catch {
          continue;
        }
        if (href.origin !== target.origin) continue;
        if (href.pathname.replace(/\/+$/, "") !== wanted) continue;
        const label = inline(link.innerText || link.textContent);
        if (label && label.length <= 80) {
          category = label;
          break;
        }
      }
    }
  } catch {
    /* URL inválida */
  }

  let phone = "";
  for (const link of document.querySelectorAll('a[href^="tel:"]')) {
    let value = "";
    try {
      value = decodeURIComponent(link.getAttribute("href").slice(4));
    } catch {
      value = link.getAttribute("href").slice(4);
    }
    value = inline(value);
    if (value) {
      phone = cut(value, 60);
      break;
    }
  }

  let email = "";
  for (const link of document.querySelectorAll('a[href^="mailto:"]')) {
    const value = inline(link.getAttribute("href").slice(7).split("?")[0]);
    if (value) {
      email = cut(value, 200);
      break;
    }
  }

  const qaWebsite = raw.match(/The website \(URL\) for [^:\n]+ is:\s*(https?:\/\/\S+)/i);
  let website = qaWebsite ? cut(qaWebsite[1].replace(/[.,)\]]+$/, ""), 300) : "";
  if (!website) {
    const blocked = [
      "chamberofcommerce.com", "facebook.com", "instagram.com", "twitter.com",
      "linkedin.com", "youtube.com", "google.com", "mktgcdn.com", "tiktok.com",
      "pinterest.com", "yelp.com"
    ];
    for (const link of document.querySelectorAll("a[href]")) {
      let href;
      try {
        href = new URL(link.getAttribute("href"), location.href);
      } catch {
        continue;
      }
      if (href.protocol !== "http:" && href.protocol !== "https:") continue;
      const host = href.hostname.toLowerCase().replace(/^www\./, "");
      if (blocked.some((domain) => host === domain || host.endsWith(`.${domain}`))) continue;
      if (!inline(link.innerText || link.textContent)) continue;
      website = cut(href.href, 300);
      break;
    }
  }

  let address = "";
  for (const link of document.querySelectorAll('a[href*="maps.google.com"], a[href*="google.com/maps"]')) {
    let query = "";
    try {
      query = inline(new URL(link.getAttribute("href"), location.href).searchParams.get("q") || "");
    } catch {
      continue;
    }
    if (!query) continue;
    let value = query;
    if (name && value.toLowerCase().startsWith(name.toLowerCase())) {
      value = value.slice(name.length).trim();
    }
    if (/\d/.test(value) && value.length >= 8) {
      address = cut(value, 300);
      break;
    }
  }
  if (!address) {
    const located = raw.match(/is located at ([^\n]+)/i);
    if (located) address = cut(located[1].replace(/\.$/, ""), 300);
  }

  const ratingMatch = raw.match(/Chamber\s+Rating[^\d]{0,60}(\d(?:\.\d+)?)\s*[-–—]\s*\(\s*([\d,]+)\s*reviews?\s*\)/i);
  let rating = ratingMatch ? cut(ratingMatch[1], 12) : "";
  let reviews = ratingMatch ? cut(ratingMatch[2], 12) : "";
  if (!reviews) {
    const countMatch = raw.match(/\(\s*([\d,]+)\s+Reviews?\s*\)/i);
    if (countMatch) reviews = cut(countMatch[1], 12);
  }
  if (!rating) {
    const starMatch = raw.match(/(\d(?:\.\d+)?)\s*Star\s+Rating/i);
    if (starMatch) rating = cut(starMatch[1], 12);
  }

  let employees = "";
  const employeeMatch = raw.match(/employs?\s+(?:approximately\s+)?([0-9]+\+?)\s+(?:people|employees)/i);
  if (employeeMatch) employees = cut(employeeMatch[1], 80);

  const hours = readHours();
  const services = readList("services", 80);
  const categories = readList("related categories", 30);
  const payment = readList("payment methods", 20);
  const description = aboutIndex >= 0 ? cut(sectionBody(aboutIndex + 1, 40).join(" "), 1200) : "";

  // Una página de verificación o un error de Chamber también tienen cuerpo: solo
  // damos la ficha por buena si encuentra varias señales del perfil.
  const signals = [phone, email, website, address, hours, description, rating].filter(Boolean).length +
    (services.length ? 1 : 0) + (categories.length ? 1 : 0) + (payment.length ? 1 : 0);
  if (signals < 3) return { ok: false, reason: "not-ready" };

  return {
    ok: true,
    profile: {
      sourceUrl: profileUrl,
      name: cut(name, 200),
      address,
      phone,
      email,
      website,
      category: cut(category, 200),
      description,
      rating,
      reviews,
      hours,
      employees,
      services,
      categories,
      payment
    }
  };
}

// --- Reseñas del perfil ----------------------------------------------------
// También se inyectan en la pestaña del perfil. El listado vive en
// #ReviewSection y se pagina con el enlace "Load More Reviews".

function chamberReviewsReadyInPage() {
  if (!document || !document.body) return { ok: false, reason: "empty" };
  if (/^just a moment/i.test(document.title || "")) return { ok: false, reason: "challenge" };
  const root = document.querySelector("#ReviewSection");
  if (!root) return { ok: false, reason: "no-section" };
  return { ok: (root.innerText || "").trim().length >= 40, reason: "short" };
}

// Toma como máximo 15 reseñas: alcanza con un lote de "Load More Reviews"
// (el propio enlace pide 15 al API), así que se hace un solo clic salvo que la
// sección ya tenga 15 o más visibles.
async function loadMoreChamberReviewsInPage(maxReviews) {
  const target = Number(maxReviews) > 0 ? Number(maxReviews) : 15;
  const root = document.querySelector("#ReviewSection");
  if (!root) return { ok: false, clicked: false, count: 0, reason: "no-section" };

  const countReviews = () => {
    const matches = (root.innerText || "").match(
      /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}/gi
    );
    return matches ? matches.length : 0;
  };

  let clicks = 0;
  let count = countReviews();
  while (count < target && clicks < 1) {
    let anchor = null;
    for (const node of document.querySelectorAll("a, button")) {
      if (/^load\s+more\s+reviews?$/i.test((node.textContent || "").trim())) {
        anchor = node;
        break;
      }
    }
    if (!anchor) break;

    const before = count;
    root.scrollIntoView({ block: "center" });
    anchor.click();
    clicks += 1;

    const deadline = Date.now() + 4500;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const after = countReviews();
      if (after > before) {
        count = after;
        break;
      }
    }
    if (count <= before) break;
  }

  return { ok: true, clicked: clicks > 0, clicks, count };
}

function parseChamberReviewsFromPage(maxReviews) {
  const limit = Number(maxReviews) > 0 ? Number(maxReviews) : 15;
  const root = document.querySelector("#ReviewSection");
  if (!root) return { ok: false, reason: "no-section" };

  const DATE = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}/i;
  const inline = (value) => String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
  const toIso = (value) => {
    const cleaned = inline(value).replace(/(\d)(st|nd|rd|th)/i, "$1");
    const parsed = Date.parse(cleaned);
    return Number.isNaN(parsed) ? "" : new Date(parsed).toISOString().slice(0, 10);
  };

  // Las tarjetas comparten estructura: agrupamos por firma tag+clases y nos
  // quedamos con el grupo más numeroso que tenga texto y una fecha.
  const groups = new Map();
  for (const el of root.querySelectorAll("div, li, article, section")) {
    const text = el.innerText || "";
    if (text.length < 40 || text.length > 6000) continue;
    if (!DATE.test(text)) continue;
    const signature = `${el.tagName}|${[...(el.classList || [])].sort().join(".")}`;
    const list = groups.get(signature) || [];
    list.push(el);
    groups.set(signature, list);
  }

  let cards = [];
  for (const list of groups.values()) {
    if (list.length > cards.length) cards = list;
  }
  if (cards.length > 1) {
    cards = cards.filter((card) => !cards.some((other) => other !== card && other.contains(card)));
  }

  const reviews = [];
  const seen = new Set();
  for (const card of cards) {
    const text = card.innerText || "";
    const lines = text.split(/\r?\n/).map((line) => inline(line)).filter(Boolean);
    if (!lines.length) continue;

    const sourceMatch = text.match(/\bon\s+(Google|Facebook|Yelp|Chamber)\b/i);
    const source = sourceMatch ? sourceMatch[1] : "";

    let date = "";
    let dateIndex = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const match = lines[i].match(DATE);
      if (match && lines[i].length <= 48) {
        date = inline(match[0]);
        dateIndex = i;
        break;
      }
    }
    if (dateIndex < 0) continue;

    let author = dateIndex > 0 ? lines[0] : "";
    author = inline(author.replace(/\s*on\s+(Google|Facebook|Yelp|Chamber)\s*$/i, ""));
    if (!author || author.length > 90 || DATE.test(author)) author = "";

    const bodyLines = lines
      .slice(dateIndex + 1)
      .filter((line) => !/^on\s+(google|facebook|yelp|chamber)$/i.test(line));
    const responseIndex = bodyLines.findIndex((line) => /business response/i.test(line));
    const textLines = responseIndex >= 0 ? bodyLines.slice(0, responseIndex) : bodyLines;
    const responseLines = responseIndex >= 0 ? bodyLines.slice(responseIndex + 1) : [];

    let response = "";
    if (responseLines.length) {
      const cleaned = [...responseLines];
      cleaned[0] = cleaned[0]
        .replace(/^on\s+\w+\s*/i, "")
        .replace(DATE, "")
        .trim();
      response = inline(cleaned.filter(Boolean).join(" "));
    }

    let rating = "";
    const ratingNode = card.querySelector("[aria-label*='star'], [data-rating], [title*='star']");
    if (ratingNode) {
      const raw = ratingNode.getAttribute("aria-label") || ratingNode.getAttribute("data-rating") || ratingNode.getAttribute("title") || "";
      const match = String(raw).match(/(\d(?:\.\d)?)/);
      if (match) rating = match[1];
    }

    const body = inline(textLines.join(" ")).slice(0, 2000);
    if (!body) continue;

    const key = `${author.toLowerCase()}|${date}|${body.slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    reviews.push({ author, date, isoDate: toIso(date), source, rating, text: body, response });
    if (reviews.length >= limit) break;
  }

  return { ok: true, limit, total: reviews.length, reviews };
}

// --- Encabezado del perfil -------------------------------------------------
// Bloque superior de la ficha (nombre, categoría, dirección, teléfono, web,
// valoración, horarios). Se inyecta igual que el resto: autocontenido.

function extractChamberHeaderFromPage() {
  if (!document || !document.body) return { ok: false, reason: "empty" };
  if (/^just a moment/i.test(document.title || "")) return { ok: false, reason: "challenge" };

  // Selector exacto del bloque; si el maquetado cambia, probamos el primer
  // section del main antes de rendirnos.
  const SECTION = "body > main > div.bg-light.p-0.p-md-4 > section";
  const section = document.querySelector(SECTION) ||
    document.querySelector("main > div > section") ||
    document.querySelector("main section");
  if (!section) return { ok: false, reason: "no-section" };
  // El respaldo no debe confundirse con el listado de reseñas.
  if (section.id === "ReviewSection" || (section.closest && section.closest("#ReviewSection"))) {
    return { ok: false, reason: "review-section" };
  }

  // Bloque de detalle del encabezado: dirección, teléfono, horarios y enlaces.
  // Si el bloque se resolvió por un respaldo, buscamos el detalle dentro de él.
  const detail = document.querySelector(`${SECTION} > div > div:nth-child(2)`) ||
    (section.querySelector ? section.querySelector(":scope > div > div:nth-child(2)") : null);

  // Listado de establecimientos parecidos: el primer div dentro del detalle.
  const similarRoot = detail && detail.querySelector ? detail.querySelector(":scope > div") : null;

  const inline = (value) => String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
  const cut = (value, max) => inline(value).slice(0, max);

  // Un mismo lector para el bloque completo y para su detalle: ambos publican
  // texto visible y los campos que se puedan reconocer.
  const readBlock = (node) => {
    if (!node) return null;
    const raw = String(node.innerText || "");
    const text = inline(raw);
    if (text.length < 10) return null;

    const lines = raw.split(/\r?\n+/).map((line) => inline(line)).filter(Boolean);

    const heading = node.querySelector("h1, h2, [itemprop='name']");
    const name = cut(heading ? heading.textContent : "", 200);

    const anchorValue = (selector, prefix) => {
      const link = node.querySelector(selector);
      if (!link) return "";
      const href = String(link.getAttribute("href") || "");
      return href.toLowerCase().startsWith(prefix) ? href.slice(prefix.length) : "";
    };
    const phone = cut(anchorValue('a[href^="tel:"]', "tel:"), 100);
    const email = cut(anchorValue('a[href^="mailto:"]', "mailto:"), 500);

    const mapsLink = node.querySelector('a[href*="maps.google.com"], a[href*="google.com/maps"]');
    let address = "";
    if (mapsLink) {
      const match = String(mapsLink.getAttribute("href") || "").match(/[?&]q=([^&]+)/);
      if (match) {
        try {
          address = cut(decodeURIComponent(match[1].replace(/\+/g, " ")), 300);
        } catch {
          address = "";
        }
      }
    }

    let website = "";
    for (const link of node.querySelectorAll("a[href]")) {
      const href = String(link.getAttribute("href") || "");
      if (!/^https?:/i.test(href)) continue;
      try {
        const url = new URL(href, location.href);
        const host = url.hostname.toLowerCase();
        if (host === "chamberofcommerce.com" || host.endsWith(".chamberofcommerce.com")) continue;
        if (host === "google.com" || host.endsWith(".google.com") || host.endsWith("googleusercontent.com")) continue;
        website = cut(url.href, 300);
        break;
      } catch {
        // Enlace inválido: seguimos con el próximo.
      }
    }

    const ratingMatch = text.match(/([0-5](?:\.\d)?)\s*(?:out of 5|de 5|\/\s*5)/i) ||
      text.match(/\b([0-5]\.\d)\b/);
    const rating = ratingMatch ? ratingMatch[1] : "";

    const reviewsMatch = text.match(/\(?([\d,]+)\)?\s*(?:reviews?|reseñas?)\b/i);
    const reviews = reviewsMatch ? cut(reviewsMatch[1], 12) : "";

    const hours = cut(
      lines.filter((line) => line.length <= 80 && /(open|closed|abierto|cerrado|closes|opens|cierra|abre)/i.test(line)).slice(0, 2).join("; "),
      300
    );

    return {
      name,
      address,
      phone,
      email,
      website,
      rating,
      reviews,
      hours,
      text: cut(raw, 4000)
    };
  };

  // Establecimientos parecidos: tarjetas con nombre, enlace, dirección, teléfono,
  // valoración (ancho de estrellas / 24px) y cantidad de reseñas.
  const collectSimilar = (node) => {
    if (!node || !node.querySelectorAll) return [];
    const items = [];
    const seen = new Set();
    for (const link of node.querySelectorAll("a[href]")) {
      const heading = link.querySelector("h5, .card-title");
      if (!heading) continue;
      const name = cut(heading.textContent, 200);
      if (!name) continue;

      let url = "";
      try {
        const resolved = new URL(String(link.getAttribute("href") || ""), location.href);
        const host = resolved.hostname.toLowerCase();
        if (resolved.protocol === "https:" && (host === "chamberofcommerce.com" || host.endsWith(".chamberofcommerce.com"))) {
          url = `${resolved.origin}${resolved.pathname}`;
        }
      } catch {
        url = "";
      }
      if (!url || seen.has(url)) continue;
      seen.add(url);

      const card = link.closest ? link.closest(".card") || link.parentElement : link.parentElement;
      const cardText = inline(card ? card.innerText : link.innerText);

      let address = "";
      const addressNode = card ? card.querySelector("address") : link.querySelector("address");
      if (addressNode) {
        const lines = String(addressNode.innerText || "")
          .split(/\r?\n+/)
          .map((line) => inline(line))
          .filter(Boolean);
        // El teléfono puede venir en la última línea de la dirección.
        const joined = lines.join(", ").replace(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\s*$/, "").replace(/,\s*$/, "");
        address = cut(joined, 300);
      }

      const phoneMatch = cardText.match(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
      const reviewsMatch = cardText.match(/\(?\s*([\d,]+)\s*reviews?\s*\)?/i);
      const star = card ? card.querySelector(".coc-star") : null;
      const width = star
        ? parseFloat(String(star.getAttribute("style") || "").replace(/^.*width:\s*([\d.]+)px.*$/, "$1"))
        : NaN;
      const rating = Number.isFinite(width) && width > 0
        ? String(Math.min(5, Math.round((width / 24) * 10) / 10))
        : "";

      items.push({
        name,
        url,
        address,
        phone: phoneMatch ? phoneMatch[0] : "",
        rating,
        reviews: reviewsMatch ? reviewsMatch[1] : ""
      });
    }
    return items;
  };

  const header = readBlock(section);
  if (!header) return { ok: false, reason: "short" };

  // El detalle es un hijo del section, así que su texto ya viene dentro del
  // bloque completo. Lo recortamos para no guardar la misma información dos veces.
  const withoutDetail = (full, part, allowEmpty) => {
    const source = String(full || "");
    const inner = String(part || "");
    if (!inner) return source;
    const index = source.indexOf(inner);
    if (index >= 0) {
      const trimmed = `${source.slice(0, index)} ${source.slice(index + inner.length)}`
        .replace(/\s+/g, " ")
        .trim();
      return trimmed || (allowEmpty ? "" : source);
    }
    // Diferencias de espacios o saltos: recortamos con una expresión tolerante.
    const pattern = inner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const trimmed = source.replace(new RegExp(pattern), " ").replace(/\s+/g, " ").trim();
    return trimmed || (allowEmpty ? "" : source);
  };

  const detailBlock = readBlock(detail);
  const similar = collectSimilar(similarRoot);
  const similarBlock = readBlock(similarRoot);
  // El listado de parecidos vive dentro del detalle: sale de ese texto y queda
  // solo en su lista estructurada.
  header.detail = detailBlock
    ? withoutDetail(detailBlock.text, similarBlock ? similarBlock.text : "", true)
    : "";
  header.text = withoutDetail(header.text, detailBlock ? detailBlock.text : "", false);
  header.similar = similar;
  header.detailFields = detailBlock
    ? {
        phone: detailBlock.phone,
        email: detailBlock.email,
        website: detailBlock.website,
        address: detailBlock.address,
        rating: detailBlock.rating,
        reviews: detailBlock.reviews,
        hours: detailBlock.hours
      }
    : null;

  return { ok: true, header };
}

// --- Datos estructurados (JSON-LD) -----------------------------------------
// Todas las fichas publican bloques schema.org. Son la fuente más fiable: se leen
// aparte del texto y se usan para completar lo que la heurística no encuentra.

function extractChamberJsonLdFromPage() {
  if (!document || !document.body) return { ok: false, reason: "empty" };
  if (/^just a moment/i.test(document.title || "")) return { ok: false, reason: "challenge" };

  const inline = (value) => String(value == null ? "" : value)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cut = (value, max) => inline(value).slice(0, max);

  const parsed = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const text = String(script.textContent || "").trim();
    if (!text) continue;
    try {
      parsed.push(JSON.parse(text));
    } catch {
      // Bloque roto: se ignora y seguimos con los demás.
    }
  }
  if (!parsed.length) return { ok: false, reason: "no-jsonld" };

  // Aplana @graph y arreglos: todo queda como una lista de nodos.
  const nodes = [];
  const walk = (value) => {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (typeof value !== "object") return;
    if (Array.isArray(value["@graph"])) walk(value["@graph"]);
    nodes.push(value);
  };
  for (const block of parsed) walk(block);

  const hasType = (node, name) => {
    const type = node["@type"];
    const types = Array.isArray(type) ? type : [type];
    return types.some((item) => typeof item === "string" && item.toLowerCase() === name.toLowerCase());
  };

  const breadcrumb = [];
  const breadcrumbNode = nodes.find((node) => hasType(node, "BreadcrumbList"));
  if (breadcrumbNode && Array.isArray(breadcrumbNode.itemListElement)) {
    for (const entry of breadcrumbNode.itemListElement) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry.item && typeof entry.item === "object" ? entry.item : entry;
      const name = cut(item.name, 200);
      if (!name) continue;
      const position = Number(entry.position);
      breadcrumb.push({
        position: Number.isFinite(position) ? position : breadcrumb.length + 1,
        name,
        url: cut(item["@id"] || item.url || "", 400)
      });
    }
    breadcrumb.sort((a, b) => a.position - b.position);
  }

  const BUSINESS_TYPES = [
    "LocalBusiness", "Organization", "Store", "AutoRepair", "AutomotiveBusiness",
    "ProfessionalService", "HomeAndConstructionBusiness", "HealthAndBeautyBusiness",
    "FoodEstablishment", "MedicalBusiness", "FinancialService"
  ];
  const businessNode = nodes.find((node) => BUSINESS_TYPES.some((type) => hasType(node, type)));

  let business = null;
  if (businessNode) {
    const addressNode = businessNode.address && typeof businessNode.address === "object" ? businessNode.address : {};
    const ratingNode = businessNode.aggregateRating && typeof businessNode.aggregateRating === "object"
      ? businessNode.aggregateRating
      : {};
    const geoNode = businessNode.geo && typeof businessNode.geo === "object" ? businessNode.geo : {};

    const hours = [];
    const specs = Array.isArray(businessNode.openingHoursSpecification) ? businessNode.openingHoursSpecification : [];
    for (const spec of specs) {
      if (!spec || typeof spec !== "object") continue;
      const days = Array.isArray(spec.dayOfWeek) ? spec.dayOfWeek.join(", ") : spec.dayOfWeek;
      const opens = cut(spec.opens, 20);
      const closes = cut(spec.closes, 20);
      const line = inline(`${days || ""} ${opens || ""}${opens || closes ? "-" : ""}${closes || ""}`);
      if (line) hours.push(cut(line, 80));
    }

    business = {
      name: cut(businessNode.name, 200),
      url: cut(businessNode.url || businessNode["@id"], 400),
      description: cut(businessNode.description, 1200),
      phone: cut(businessNode.telephone, 40),
      email: cut(businessNode.email, 500).replace(/^mailto:/i, ""),
      priceRange: cut(businessNode.priceRange, 40),
      street: cut(addressNode.streetAddress, 200),
      city: cut(addressNode.addressLocality, 100),
      state: cut(addressNode.addressRegion, 100),
      postalCode: cut(addressNode.postalCode, 20),
      country: cut(addressNode.addressCountry, 60),
      rating: cut(ratingNode.ratingValue, 12),
      reviews: cut(ratingNode.reviewCount || ratingNode.ratingCount, 12),
      latitude: cut(geoNode.latitude, 20),
      longitude: cut(geoNode.longitude, 20),
      hours
    };
  }

  return { ok: true, blocks: parsed.length, breadcrumb, business };
}

function normalizeChamberProfileUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password) return "";
    if (host !== "chamberofcommerce.com" && !host.endsWith(".chamberofcommerce.com")) return "";
    if (!url.pathname.startsWith("/business-directory/")) return "";
    // La página compara con `origin + pathname` en minúsculas: si acá se
    // preservara el caso, un perfil con tramo en mayúsculas nunca matchearía.
    return `${url.origin}${url.pathname}`.toLowerCase();
  } catch {
    return "";
  }
}

// Extrae el perfil de una pestaña ya abierta. Si Chamber pide una verificación
// la extracción devuelve "not-ready" y el trabajo reintenta.
async function extractChamberProfileFromTab(tabId, profileUrl) {
  if (tabId == null) return { ok: false, reason: "no-tab" };
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: extractChamberProfileFromPage,
      args: [profileUrl]
    });
    const result = injection?.result;
    return result && typeof result === "object" ? result : { ok: false, reason: "empty" };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

// El encabezado es opcional: si la sección no está, el perfil se devuelve igual.
async function extractChamberHeaderFromTab(tabId) {
  if (tabId == null) return { ok: false, reason: "no-tab" };
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: extractChamberHeaderFromPage
    });
    const result = injection?.result;
    return result && typeof result === "object" ? result : { ok: false, reason: "empty" };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

// Completa solo los campos vacíos del perfil con lo leído en el encabezado (y,
// si hiciera falta, en su bloque de detalle) y conserva ambos textos visibles
// como evidencia para la propuesta.
function mergeChamberHeader(profile, header) {
  const merged = { ...profile };
  const sources = [header, header.detailFields || {}];
  for (const field of ["name", "address", "phone", "email", "website", "category", "rating", "reviews", "hours"]) {
    if (merged[field]) continue;
    for (const source of sources) {
      if (source && source[field]) {
        merged[field] = source[field];
        break;
      }
    }
  }
  merged.header = typeof header.text === "string" ? header.text : "";
  merged.headerDetail = typeof header.detail === "string" ? header.detail : "";
  merged.similar = Array.isArray(header.similar) ? header.similar : [];
  return merged;
}

// El JSON-LD es opcional: si la ficha no lo publica, el perfil se devuelve igual.
async function extractChamberJsonLdFromTab(tabId) {
  if (tabId == null) return { ok: false, reason: "no-tab" };
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: extractChamberJsonLdFromPage
    });
    const result = injection?.result;
    return result && typeof result === "object" ? result : { ok: false, reason: "empty" };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

// El schema.org es la fuente más fiable: completa los campos vacíos del perfil y
// guarda la ruta del directorio (que además da la categoría real).
function mergeChamberJsonLd(profile, jsonLd) {
  const merged = { ...profile };
  const business = jsonLd.business || {};
  const details = [business.street, business.city, [business.state, business.postalCode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const breadcrumb = Array.isArray(jsonLd.breadcrumb) ? jsonLd.breadcrumb : [];
  // En la ruta, el último nombre es el negocio y el anterior es su categoría.
  const category = breadcrumb.length >= 2 ? breadcrumb[breadcrumb.length - 2].name : "";
  const hours = Array.isArray(business.hours) ? business.hours.join("; ") : "";

  const source = {
    name: business.name,
    address: details,
    phone: business.phone,
    email: business.email,
    category,
    rating: business.rating,
    reviews: business.reviews,
    hours,
    description: business.description
  };
  for (const field of ["name", "address", "phone", "email", "category", "rating", "reviews", "hours", "description"]) {
    if (!merged[field] && source[field]) merged[field] = source[field];
  }

  merged.breadcrumb = breadcrumb.map((item) => item.name).join(" > ");
  merged.breadcrumbList = breadcrumb;
  return merged;
}

async function findChamberProfileTab(key) {
  try {
    const tabs = await chrome.tabs.query({ url: "https://www.chamberofcommerce.com/*" });
    return tabs.find((tab) => tab.id != null && normalizeChamberProfileUrl(tab.url) === key) || null;
  } catch {
    return null;
  }
}

function publishChamberProfile(identity, key, payload) {
  chrome.runtime.sendMessage(
    { action: "chamberProfileResult", identity, key, ...payload },
    () => void chrome.runtime.lastError
  );
}

const CHAMBER_PROFILE_JOB_ATTEMPTS = 90;
const CHAMBER_PROFILE_JOB_DELAY = 2000;
const chamberProfileJobs = new Map();

// Flujo de captura de la ficha. Reutiliza una pestaña ya abierta del perfil; si
// no hay, la abre visible para que el usuario resuelva una verificación.
function startChamberProfileCapture(identity, rawUrl) {
  const key = normalizeChamberProfileUrl(rawUrl);
  if (!key) {
    return { status: "error", error: "La URL del perfil no pertenece a chamberofcommerce.com." };
  }
  if (chamberProfileJobs.has(key)) return { status: "started", key };

  const job = { key, identity, tabId: null, attempts: 0, timer: null, inFlight: false, finished: false };
  chamberProfileJobs.set(key, job);

  const cleanup = () => {
    job.finished = true;
    if (job.timer) clearTimeout(job.timer);
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    if (chamberProfileJobs.get(key) === job) chamberProfileJobs.delete(key);
  };

  const finish = (payload) => {
    if (job.finished) return;
    cleanup();
    publishChamberProfile(job.identity, key, payload);
  };

  const attempt = async () => {
    if (job.finished || job.inFlight) return;
    job.inFlight = true;
    job.attempts += 1;
    const result = await extractChamberProfileFromTab(job.tabId, key);
    if (job.finished) {
      job.inFlight = false;
      return;
    }

    if (result.ok && result.profile) {
      // JSON-LD primero (fuente estructurada) y encabezado después (texto y
      // listado de parecidos). Ambos son opcionales: si fallan, la ficha se
      // publica igual.
      let profile = result.profile;
      const jsonLd = await extractChamberJsonLdFromTab(job.tabId);
      if (job.finished) {
        job.inFlight = false;
        return;
      }
      if (jsonLd.ok) profile = mergeChamberJsonLd(profile, jsonLd);

      const header = await extractChamberHeaderFromTab(job.tabId);
      job.inFlight = false;
      if (job.finished) return;
      if (header.ok && header.header) profile = mergeChamberHeader(profile, header.header);

      finish({ status: "ok", profile });
      return;
    }
    job.inFlight = false;
    if (job.attempts >= CHAMBER_PROFILE_JOB_ATTEMPTS) {
      finish({
        status: "error",
        error: "Chamber no mostró la ficha. Completá la verificación en la pestaña y volvé a intentar."
      });
      return;
    }
    job.timer = setTimeout(attempt, CHAMBER_PROFILE_JOB_DELAY);
  };

  function onUpdated(id, info) {
    if (id === job.tabId && info.status === "complete") setTimeout(attempt, 600);
  }

  function onRemoved(id) {
    if (id === job.tabId) finish({ status: "error", error: "La pestaña del perfil se cerró antes de leer los datos." });
  }

  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);

  findChamberProfileTab(key)
    .then((tab) => {
      if (job.finished) return;
      if (tab) {
        job.tabId = tab.id;
        attempt();
        return;
      }
      chrome.tabs.create({ url: key, active: true }, (created) => {
        if (chrome.runtime.lastError) {
          finish({ status: "error", error: chrome.runtime.lastError.message });
          return;
        }
        if (job.finished) return;
        job.tabId = created.id;
        attempt();
      });
    })
    .catch((error) => finish({ status: "error", error: error.message }));

  return { status: "started", key };
}

// Ejecuta una función en la pestaña de Chamber y devuelve su resultado. Todas
// las funciones inyectadas son autocontenidas: chrome.scripting las serializa.
async function runInChamberTab(tabId, func, args) {
  if (tabId == null) return { ok: false, reason: "no-tab" };
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func,
      args: Array.isArray(args) ? args : []
    });
    const result = injection?.result;
    return result && typeof result === "object" ? result : { ok: false, reason: "empty" };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

const CHAMBER_REVIEWS_LIMIT = 15;
const CHAMBER_REVIEWS_JOB_ATTEMPTS = 90;
const CHAMBER_REVIEWS_JOB_DELAY = 2000;
const chamberReviewJobs = new Map();

function publishChamberReviews(key, payload, action) {
  chrome.runtime.sendMessage({ action, ...payload }, () => void chrome.runtime.lastError);
}

// Captura las primeras 15 reseñas del perfil: espera a que #ReviewSection tenga
// contenido, hace un único clic en "Load More Reviews" (el enlace ya pide 15) y
// parsea las tarjetas. Reutiliza la pestaña del perfil o la abre para que el
// usuario resuelva una verificación.
function startChamberReviewsCapture(identity, rawUrl) {
  const key = normalizeChamberProfileUrl(rawUrl);
  if (!key) {
    return { status: "error", error: "La URL del perfil no pertenece a chamberofcommerce.com." };
  }
  if (chamberReviewJobs.has(key)) return { status: "started", key, limit: CHAMBER_REVIEWS_LIMIT };

  const job = {
    key,
    identity,
    tabId: null,
    attempts: 0,
    timer: null,
    inFlight: false,
    finished: false,
    phase: "ready"
  };
  chamberReviewJobs.set(key, job);

  const cleanup = () => {
    job.finished = true;
    if (job.timer) clearTimeout(job.timer);
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    if (chamberReviewJobs.get(key) === job) chamberReviewJobs.delete(key);
  };

  const finish = (payload) => {
    if (job.finished) return;
    cleanup();
    publishChamberReviews(key, { identity: job.identity, key, ...payload }, "chamberReviewsResult");
  };

  const nextPhase = (phase, delay) => {
    job.phase = phase;
    job.attempts = 0;
    job.timer = setTimeout(attempt, delay);
  };

  const attempt = async () => {
    if (job.finished || job.inFlight) return;
    job.inFlight = true;
    job.attempts += 1;

    let result;
    if (job.phase === "ready") {
      result = await runInChamberTab(job.tabId, chamberReviewsReadyInPage, []);
    } else if (job.phase === "expand") {
      result = await runInChamberTab(job.tabId, loadMoreChamberReviewsInPage, [CHAMBER_REVIEWS_LIMIT]);
    } else {
      result = await runInChamberTab(job.tabId, parseChamberReviewsFromPage, [CHAMBER_REVIEWS_LIMIT]);
    }
    job.inFlight = false;
    if (job.finished) return;

    if (job.phase === "ready" && result.ok) {
      publishChamberReviews(key, {
        identity: job.identity,
        key,
        status: "progress",
        phase: "expand",
        limit: CHAMBER_REVIEWS_LIMIT
      }, "chamberReviewsProgress");
      nextPhase("expand", 200);
      return;
    }

    if (job.phase === "expand" && result.ok) {
      publishChamberReviews(key, {
        identity: job.identity,
        key,
        status: "progress",
        phase: "parse",
        count: Number(result.count) || 0,
        limit: CHAMBER_REVIEWS_LIMIT
      }, "chamberReviewsProgress");
      nextPhase("parse", 300);
      return;
    }

    if (job.phase === "parse" && result.ok && Array.isArray(result.reviews)) {
      finish({
        status: "ok",
        limit: CHAMBER_REVIEWS_LIMIT,
        count: result.reviews.length,
        reviews: result.reviews
      });
      return;
    }

    if (job.attempts >= CHAMBER_REVIEWS_JOB_ATTEMPTS) {
      finish({
        status: "error",
        error: "Chamber no mostró las reseñas. Completá la verificación en la pestaña y volvé a intentar."
      });
      return;
    }
    job.timer = setTimeout(attempt, CHAMBER_REVIEWS_JOB_DELAY);
  };

  function onUpdated(id, info) {
    if (id === job.tabId && info.status === "complete") setTimeout(attempt, 600);
  }

  function onRemoved(id) {
    if (id === job.tabId) finish({ status: "error", error: "La pestaña del perfil se cerró antes de leer las reseñas." });
  }

  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);

  findChamberProfileTab(key)
    .then((tab) => {
      if (job.finished) return;
      if (tab) {
        job.tabId = tab.id;
        attempt();
        return;
      }
      chrome.tabs.create({ url: `${key}#ReviewSection`, active: true }, (created) => {
        if (chrome.runtime.lastError) {
          finish({ status: "error", error: chrome.runtime.lastError.message });
          return;
        }
        if (job.finished) return;
        job.tabId = created.id;
        attempt();
      });
    })
    .catch((error) => finish({ status: "error", error: error.message }));

  return { status: "started", key, limit: CHAMBER_REVIEWS_LIMIT };
}

const CHAMBER_REVIEWS_STORED_LIMIT = 15;

// Normaliza una reseña capturada. Todo lo que llega del DOM se vuelve a recortar
// acá: el popup no es la última línea de defensa.
function chamberReviewEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim().slice(0, 2000) : "";
  if (!text) return null;
  return {
    author: typeof raw.author === "string" ? raw.author.replace(/\s+/g, " ").trim().slice(0, 90) : "",
    date: typeof raw.date === "string" ? raw.date.replace(/\s+/g, " ").trim().slice(0, 40) : "",
    isoDate: typeof raw.isoDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.isoDate) ? raw.isoDate : "",
    source: ["Google", "Facebook", "Yelp", "Chamber"].includes(raw.source) ? raw.source : "",
    rating: typeof raw.rating === "string" && /^\d(?:\.\d)?$/.test(raw.rating) ? raw.rating : "",
    text,
    response: typeof raw.response === "string" ? raw.response.replace(/\s+/g, " ").trim().slice(0, 2000) : ""
  };
}

function chamberReviewList(value) {
  if (!Array.isArray(value)) return [];
  const reviews = [];
  const seen = new Set();
  for (const raw of value) {
    const review = chamberReviewEntry(raw);
    if (!review) continue;
    const key = `${review.author.toLowerCase()}|${review.isoDate || review.date}|${review.text.slice(0, 80).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reviews.push(review);
    if (reviews.length >= CHAMBER_REVIEWS_STORED_LIMIT) break;
  }
  return reviews;
}

function chamberLatestReviewDate(reviews) {
  let latest = "";
  for (const review of reviews) {
    if (review.isoDate && review.isoDate > latest) latest = review.isoDate;
  }
  return latest;
}

const CHAMBER_SIMILAR_STORED_LIMIT = 12;
const CHAMBER_BREADCRUMB_STORED_LIMIT = 10;

// Enlace de una página de Chamber. Acepta rutas relativas: el directorio mezcla
// /business-directory/... con /united-states/..., así que validamos el host.
function chamberPageUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const url = new URL(raw.trim(), "https://www.chamberofcommerce.com");
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:") return "";
    if (host !== "chamberofcommerce.com" && !host.endsWith(".chamberofcommerce.com")) return "";
    return `${url.origin}${url.pathname}`;
  } catch {
    return "";
  }
}

function chamberSimilarEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = chamberProfileText(raw.name, 200);
  if (!name) return null;
  const rating = typeof raw.rating === "string" ? raw.rating.trim() : "";
  return {
    name,
    url: chamberPageUrl(raw.url),
    address: chamberProfileText(raw.address, 300),
    phone: chamberProfileText(raw.phone, 40),
    rating: /^[0-5](?:\.\d)?$/.test(rating) ? rating : "",
    reviews: chamberProfileText(raw.reviews, 12).replace(/[^\d]/g, "")
  };
}

function chamberSimilarList(value) {
  if (!Array.isArray(value)) return [];
  const items = [];
  const seen = new Set();
  for (const raw of value) {
    const entry = chamberSimilarEntry(raw);
    if (!entry) continue;
    const key = `${entry.name.toLowerCase()}|${entry.address.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(entry);
    if (items.length >= CHAMBER_SIMILAR_STORED_LIMIT) break;
  }
  return items;
}

// Ruta del directorio publicada en el JSON-LD (BreadcrumbList).
function chamberBreadcrumbEntry(raw, index) {
  if (!raw || typeof raw !== "object") return null;
  const name = chamberProfileText(raw.name, 200);
  if (!name) return null;
  const position = Number(raw.position);
  return {
    position: Number.isFinite(position) && position > 0 ? position : index + 1,
    name,
    url: chamberPageUrl(raw.url)
  };
}

function chamberBreadcrumbList(value) {
  if (!Array.isArray(value)) return [];
  const items = [];
  for (const raw of value) {
    const entry = chamberBreadcrumbEntry(raw, items.length);
    if (!entry) continue;
    items.push(entry);
    if (items.length >= CHAMBER_BREADCRUMB_STORED_LIMIT) break;
  }
  return items;
}

// Resumen de una línea para la columna del export.
function chamberBreadcrumbText(items) {
  return items.map((item) => item.name).join(" > ").slice(0, 500);
}

// Resumen de una línea para la columna del export; el listado completo viaja en
// el JSON.
function chamberSimilarSummary(items) {
  return items
    .map((item) => {
      const meta = [item.rating, item.reviews ? `${item.reviews} res.` : ""].filter(Boolean).join(", ");
      return meta ? `${item.name} (${meta})` : item.name;
    })
    .join(" | ")
    .slice(0, 1500);
}

function chamberProfileText(value, maxLength) {
  const text = Array.isArray(value)
    ? value.map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean).join("; ")
    : typeof value === "string" ? value.trim() : "";
  return text.replace(/\s+/g, " ").slice(0, maxLength);
}

// El encabezado conserva los saltos de línea (una línea por dato visible); el
// resto de los campos se guardan en una sola línea.
function chamberHeaderText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, maxLength);
}

const CHAMBER_PROFILE_TEXT_FIELDS = [
  ["address", 300],
  ["rating", 12],
  ["reviews", 12],
  ["hours", 600],
  ["employees", 80],
  ["services", 1500],
  ["categories", 800],
  ["payment", 300]
];

async function fetchChamberSearchJson(searchUrl) {
  try {
    const response = await fetch(searchUrl, {
      credentials: "include",
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return { error: `Chamber respondió ${response.status}.` };
    return { payload: JSON.parse(await response.text()) };
  } catch (error) {
    return { error: error.message };
  }
}

async function readChamberTabText(tabId) {
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const candidates = [
          document.body ? document.body.innerText : "",
          document.body ? document.body.textContent : "",
          document.documentElement ? document.documentElement.textContent : ""
        ].filter(Boolean).map((text) => text.trim());
        candidates.sort((a, b) => b.length - a.length);
        return candidates[0] || "";
      }
    });
    return injection?.result || "";
  } catch {
    return "";
  }
}

function captureChamberSearchViaTab(searchUrl) {
  return new Promise((resolve) => {
    let tabId = null;
    let settled = false;
    let timer = null;
    let readAttempts = 0;
    let reading = false;

    const finish = (result, keepOpen = false) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      if (!keepOpen && tabId != null) {
        chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
      }
      resolve(result);
    };

    const tryRead = async () => {
      if (settled || tabId == null || reading) return;
      reading = true;
      const text = await readChamberTabText(tabId);
      reading = false;
      if (settled) return;
      if (!text) {
        finish({ error: "No se pudo leer la pestaña de Chamber. Probá con la búsqueda manual." });
        return;
      }
      try {
        finish({ payload: JSON.parse(text.replace(/^\uFEFF/, "")) });
      } catch {
        readAttempts += 1;
        if (readAttempts < 3) {
          // La verificación de seguridad de Chamber puede resolverse sola en unos segundos.
          setTimeout(tryRead, 1200 * readAttempts);
          return;
        }
        finish({
          error: "Chamber pidió una verificación. Usá «Abrir búsqueda de Chamber manualmente» para completarla y capturar los datos."
        });
      }
    };

    function onUpdated(id, info) {
      if (id === tabId && info.status === "complete") setTimeout(tryRead, 300);
    }

    function onRemoved(id) {
      if (id === tabId) {
        finish({ error: "La pestaña de Chamber se cerró antes de leer la respuesta." }, true);
      }
    }

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    timer = setTimeout(() => finish({ error: "Chamber tardó demasiado en responder. Probá con la búsqueda manual." }), 20000);

    chrome.tabs.create({ url: searchUrl, active: false }, (tab) => {
      if (chrome.runtime.lastError) {
        finish({ error: chrome.runtime.lastError.message }, true);
        return;
      }
      tabId = tab.id;
    });
  });
}

function chamberApiPath(record) {
  const url = new URL(buildChamberSearchUrl(record.name, record.address));
  return `${url.pathname}${url.search}`;
}

// Ejecuta el fetch del endpoint JSON desde la propia pestaña de Chamber.
// Así la petición es same-origin, viaja con las cookies de la sesión que ya
// pasó la verificación de Cloudflare y no depende de CORS.
async function fetchChamberJsonInTab(tabId, apiPath) {
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (path) => {
        try {
          const response = await fetch(path, {
            credentials: "include",
            headers: { Accept: "application/json" }
          });
          return { ok: response.ok, status: response.status, text: await response.text() };
        } catch (error) {
          return { ok: false, status: 0, error: error.message };
        }
      },
      args: [apiPath]
    });
    return injection?.result || { ok: false, status: 0 };
  } catch (error) {
    return { ok: false, status: 0, error: error.message };
  }
}

// Flujo manual: abre la página de resultados en una pestaña visible para que el
// usuario complete la verificación si aparece, y captura el JSON en segundo
// plano desde esa misma pestaña. El resultado se publica como mensaje.
function startChamberManualCapture(identity) {
  const { name, mapsUrl } = identity || {};
  const record = scrapedData.find((item) => item.name === name && item.mapsUrl === mapsUrl);
  if (!record) {
    return { status: "error", error: "No se encontró el negocio en los resultados de esta sesión." };
  }

  const humanSearchUrl = buildChamberHumanUrl(record.name, record.address);
  const apiPath = chamberApiPath(record);
  let tabId = null;
  let attempts = 0;
  let finished = false;
  let inFlight = false;
  let retryTimer = null;

  const stop = () => {
    finished = true;
    if (retryTimer) clearTimeout(retryTimer);
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
  };

  const publish = (payload) => {
    chrome.runtime.sendMessage(
      { action: "chamberManualResult", identity: { name, mapsUrl }, ...payload },
      () => void chrome.runtime.lastError
    );
  };

  const attempt = async () => {
    if (finished || inFlight || tabId == null) return;
    inFlight = true;
    attempts += 1;
    const result = await fetchChamberJsonInTab(tabId, apiPath);
    inFlight = false;
    if (finished) return;

    if (result.ok) {
      try {
        const payload = JSON.parse(result.text);
        stop();
        publish({
          status: "ok",
          searchUrl: humanSearchUrl,
          places: sortChamberPlaces(chamberPlacesFromPayload(payload), record)
        });
        return;
      } catch {
        // Puede seguir la verificación o el render inicial: reintentamos.
      }
    }

    if (attempts < 60) {
      retryTimer = setTimeout(attempt, 3000);
      return;
    }

    stop();
    publish({
      status: "error",
      searchUrl: humanSearchUrl,
      error: "Chamber no devolvió datos. Completá la verificación en la pestaña y volvé a intentar."
    });
  };

  function onUpdated(id, info) {
    if (id === tabId && info.status === "complete") setTimeout(attempt, 800);
  }

  function onRemoved(id) {
    if (id === tabId) {
      stop();
      publish({ status: "error", error: "La pestaña de Chamber se cerró antes de leer la respuesta." });
    }
  }

  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);

  chrome.tabs.create({ url: humanSearchUrl, active: true }, (tab) => {
    if (chrome.runtime.lastError) {
      stop();
      publish({ status: "error", error: chrome.runtime.lastError.message });
      return;
    }
    tabId = tab.id;
  });

  return { status: "started", searchUrl: humanSearchUrl };
}

async function fetchChamberMatches(identity) {
  const { name, mapsUrl } = identity || {};
  const record = scrapedData.find((item) => item.name === name && item.mapsUrl === mapsUrl);
  if (!record) {
    return { status: "error", error: "No se encontró el negocio en los resultados de esta sesión." };
  }
  const searchUrl = buildChamberSearchUrl(record.name, record.address);
  const humanSearchUrl = buildChamberHumanUrl(record.name, record.address);

  const fetched = await fetchChamberSearchJson(searchUrl);
  if (fetched.payload) {
    const places = sortChamberPlaces(chamberPlacesFromPayload(fetched.payload), record);
    return { status: "ok", searchUrl: humanSearchUrl, places };
  }

  const captured = await captureChamberSearchViaTab(searchUrl);
  if (captured.payload) {
    const places = sortChamberPlaces(chamberPlacesFromPayload(captured.payload), record);
    return { status: "ok", searchUrl: humanSearchUrl, places };
  }

  return {
    status: "error",
    error: captured.error || fetched.error || "No se pudo consultar Chamber.",
    searchUrl: humanSearchUrl
  };
}

chrome.runtime.onInstalled.addListener(() => {
  console.log("Google Maps & Local Finder Scraper instalado.");
});

// Listener central de mensajes
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "updateBadge") {
    const { text, color } = message;
    chrome.action.setBadgeText({ text: text || "" });
    if (color) {
      chrome.action.setBadgeBackgroundColor({ color });
    }
    sendResponse({ status: "badgeUpdated" });
    return true;
  }

  // Guardar item extraído desde content.js
  if (message.action === "itemScraped") {
    processScrapedItem(message).then(sendResponse).catch((error) => {
      console.error("[Maps Scraper BG] No se pudo guardar el resultado:", error);
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }

  if (message.action === "startScrapeBatch") {
    startScrapeBatch(message.queries, message.options).then(sendResponse).catch((error) => {
      console.error("[Maps Scraper BG] No se pudo iniciar el lote:", error);
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }

  if (message.action === "stopScrapeBatch") {
    stopScrapeBatch().then(sendResponse).catch((error) => {
      console.error("[Maps Scraper BG] No se pudo detener el lote:", error);
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }

  if (message.action === "getChamberReviewRecord") {
    batchInitialization.then(() => {
      const { name, mapsUrl } = message.identity || {};
      const record = scrapedData.find((item) => item.name === name && item.mapsUrl === mapsUrl);
      sendResponse(record
        ? { status: "found", record }
        : { status: "error", error: "No se encontró el negocio en los resultados de esta sesión." });
    }).catch((error) => {
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }

  if (message.action === "fetchChamberMatches") {
    batchInitialization
      .then(() => fetchChamberMatches(message.identity))
      .then(sendResponse)
      .catch((error) => {
        console.error("[Maps Scraper BG] No se pudo buscar en Chamber:", error);
        sendResponse({ status: "error", error: error.message });
      });
    return true;
  }

  if (message.action === "chamberManualCapture") {
    batchInitialization
      .then(() => sendResponse(startChamberManualCapture(message.identity)))
      .catch((error) => {
        console.error("[Maps Scraper BG] No se pudo iniciar la búsqueda manual:", error);
        sendResponse({ status: "error", error: error.message });
      });
    return true;
  }

  if (message.action === "chamberProfileCapture") {
    try {
      sendResponse(startChamberProfileCapture(message.identity, message.profileUrl));
    } catch (error) {
      console.error("[Maps Scraper BG] No se pudo iniciar la captura del perfil:", error);
      sendResponse({ status: "error", error: error.message });
    }
    return true;
  }

  if (message.action === "chamberReviewsCapture") {
    try {
      sendResponse(startChamberReviewsCapture(message.identity, message.profileUrl));
    } catch (error) {
      console.error("[Maps Scraper BG] No se pudo iniciar la captura de reseñas:", error);
      sendResponse({ status: "error", error: error.message });
    }
    return true;
  }

  if (message.action === "saveChamberReviewRecord") {
    batchInitialization.then(async () => {
      const { identity, details } = message;
      const { name, mapsUrl } = identity || {};
      const record = scrapedData.find((item) => item.name === name && item.mapsUrl === mapsUrl);
      if (!record) {
        sendResponse({ status: "error", error: "No se encontró el negocio en los resultados de esta sesión." });
        return;
      }
      if (!details || !["Verificado", "Sin coincidencia"].includes(details.status)) {
        sendResponse({ status: "error", error: "El estado de revisión no es válido." });
        return;
      }

      const profileUrl = typeof details.profileUrl === "string" ? details.profileUrl.trim() : "";
      if (details.status === "Verificado") {
        if (!profileUrl || profileUrl.length > 2048) {
          sendResponse({ status: "error", error: "Introduce una URL de perfil válida (máximo 2048 caracteres)." });
          return;
        }
        let profile;
        try {
          profile = new URL(profileUrl);
        } catch {
          sendResponse({ status: "error", error: "Introduce la URL del perfil de Chamber of Commerce." });
          return;
        }
        const host = profile.hostname.toLowerCase();
        if (profile.protocol !== "https:" || profile.username || profile.password ||
          (host !== "chamberofcommerce.com" && !host.endsWith(".chamberofcommerce.com"))) {
          sendResponse({ status: "error", error: "La URL debe pertenecer a chamberofcommerce.com." });
          return;
        }
      }

      const fields = [
        ["category", 200],
        ["description", 1200],
        ["email", 500],
        ["phone", 100],
        ["website", 500]
      ];
      const previousRecord = { ...record };
      record.chamberOfCommerceStatus = details.status;
      record.chamberOfCommerceUrl = details.status === "Verificado" ? profileUrl : "";
      record.chamberOfCommerceCheckedAt = new Date().toISOString();
      for (const [field, maxLength] of fields) {
        const value = details.status === "Verificado" && typeof details[field] === "string"
          ? details[field].trim().slice(0, maxLength)
          : "";
        record[`chamberOfCommerce${field[0].toUpperCase()}${field.slice(1)}`] = value;
      }

      const profile = details.profile && typeof details.profile === "object" ? details.profile : null;
      for (const [field, maxLength] of CHAMBER_PROFILE_TEXT_FIELDS) {
        record[`chamberOfCommerce${field[0].toUpperCase()}${field.slice(1)}`] =
          details.status === "Verificado" && profile ? chamberProfileText(profile[field], maxLength) : "";
      }
      record.chamberOfCommerceHeader = details.status === "Verificado" && profile
        ? chamberHeaderText(profile.header, 2000)
        : "";
      record.chamberOfCommerceHeaderDetail = details.status === "Verificado" && profile
        ? chamberHeaderText(profile.headerDetail, 2000)
        : "";

      // Solo las primeras 15 reseñas capturadas, sin duplicados y con la fecha
      // más reciente a mano para no recorrer el arreglo en cada export.
      const reviews = details.status === "Verificado"
        ? chamberReviewList(details.reviews)
        : [];
      record.chamberOfCommerceReviewList = reviews;
      record.chamberOfCommerceReviewCount = reviews.length;
      record.chamberOfCommerceReviewsLatest = chamberLatestReviewDate(reviews);

      // Establecimientos parecidos: lista estructurada (máx. 12) y un resumen de
      // una línea para el CSV/Excel.
      const similar = details.status === "Verificado" && profile
        ? chamberSimilarList(profile.similar)
        : [];
      record.chamberOfCommerceSimilarList = similar;
      record.chamberOfCommerceSimilarCount = similar.length;
      record.chamberOfCommerceSimilarSummary = chamberSimilarSummary(similar);

      // Ruta del directorio (BreadcrumbList del JSON-LD): estado, ciudad,
      // categoría y negocio en el orden publicado.
      const breadcrumb = details.status === "Verificado" && profile
        ? chamberBreadcrumbList(profile.breadcrumbList)
        : [];
      record.chamberOfCommerceBreadcrumbList = breadcrumb;
      record.chamberOfCommerceBreadcrumb = chamberBreadcrumbText(breadcrumb);

      try {
        await persistScrapedData();
        sendResponse({ status: "saved", record });
      } catch (error) {
        for (const key of Object.keys(record)) {
          if (!Object.hasOwn(previousRecord, key)) delete record[key];
        }
        Object.assign(record, previousRecord);
        sendResponse({ status: "error", error: `No se pudo guardar la revisión: ${error.message}` });
      }
    }).catch((error) => {
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }

  // Notificar fin de scraping desde content.js
  if (message.action === "scrapingFinished") {
    if (scrapeBatch && sender.tab?.id === scrapeBatch.tabId) {
      advanceScrapeBatch().then(sendResponse).catch((error) => {
        console.error("[Maps Scraper BG] No se pudo avanzar el lote:", error);
        failScrapeBatch(error);
        sendResponse({ status: "error", error: error.message });
      });
      return true;
    }

    isScraping = false;
    sendResponse({ status: "finished" });
    return true;
  }

  // Consultar estado de ejecución y datos guardados (popup)
  // Cargar un export JSON (dashboard o extensión) y reemplazar los resultados
  // de la sesión, para poder seguir trabajando sin volver a scrapear.
  if (message.action === "importScrapedData") {
    batchInitialization.then(async () => {
      if (isScraping) {
        sendResponse({ status: "error", error: "Detené el scraping antes de cargar un archivo." });
        return;
      }
      const incoming = Array.isArray(message.records) ? message.records : [];
      if (!incoming.length) {
        sendResponse({ status: "error", error: "El archivo no tiene locales para cargar." });
        return;
      }
      if (incoming.length > MAX_IMPORTED_RECORDS) {
        sendResponse({ status: "error", error: `El archivo supera el máximo de ${MAX_IMPORTED_RECORDS} locales.` });
        return;
      }
      const records = sanitizeImportedRecords(incoming);
      if (!records.length) {
        sendResponse({ status: "error", error: "Ninguna fila del archivo parece un local (sin nombre ni URL de Maps)." });
        return;
      }

      const previousData = scrapedData;
      const previousScrapingState = isScraping;
      scrapedData = records;
      isScraping = false;
      try {
        await persistScrapedData();
        chrome.action.setBadgeText({ text: "" });
        sendResponse({ status: "imported", count: records.length, skipped: incoming.length - records.length });
      } catch (error) {
        scrapedData = previousData;
        isScraping = previousScrapingState;
        console.error("[Maps Scraper BG] No se pudo importar el archivo:", error);
        sendResponse({ status: "error", error: `No se pudo guardar el archivo cargado: ${error.message}` });
      }
    }).catch((error) => {
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }

  if (message.action === "getScrapedState") {
    batchInitialization.then(() => {
      sendResponse({
        scrapedData,
        isScraping,
        batch: scrapeBatch
          ? { index: scrapeBatch.index, total: scrapeBatch.queries.length }
          : null
      });
    });
    return true;
  }

  // Actualizar estado de ejecución
  if (message.action === "setScrapingState") {
    isScraping = message.isScraping;
    sendResponse({ status: "stateUpdated" });
    return true;
  }

  // Limpiar base de datos temporal
  if (message.action === "clearScrapedData") {
    batchInitialization.then(async () => {
      const previousData = scrapedData;
      const previousScrapingState = isScraping;
      scrapedData = [];
      isScraping = false;
      try {
        await persistScrapedData();
        chrome.action.setBadgeText({ text: "" });
        sendResponse({ status: "cleared" });
      } catch (error) {
        scrapedData = previousData;
        isScraping = previousScrapingState;
        console.error("[Maps Scraper BG] No se pudieron limpiar los resultados de sesión:", error);
        sendResponse({ status: "error", error: `No se pudieron limpiar los resultados: ${error.message}` });
      }
    }).catch((error) => {
      sendResponse({ status: "error", error: error.message });
    });
    return true;
  }
});

async function processScrapedItem(message) {
  await batchInitialization;
  const itemData = message.data;
  const options = message.options || {};
  const duplicate = itemData.mapsUrl && itemData.name && scrapedData.some((item) =>
    item.mapsUrl === itemData.mapsUrl && item.name === itemData.name
  );
  if (duplicate) return { status: "duplicate" };

  itemData.emails = itemData.emails || "";
  itemData.additionalPhones = itemData.additionalPhones || "";
  itemData.socialProfiles = itemData.socialProfiles || "";
  itemData.webStatus = !itemData.website
    ? "No tiene web"
    : options.websiteStatus === false
      ? "No verificado"
      : "Verificando...";

  scrapedData.push(itemData);
  try {
    await persistScrapedData();
  } catch (error) {
    const failedItemIndex = scrapedData.indexOf(itemData);
    if (failedItemIndex !== -1) scrapedData.splice(failedItemIndex, 1);
    throw error;
  }
  console.log(`[Maps Scraper BG] Item guardado: ${itemData.name}. Total: ${scrapedData.length}`);

  chrome.runtime.sendMessage({
    action: "itemScrapedBroadcast",
    data: itemData,
    totalCount: scrapedData.length
  }).catch(() => {});

  if (itemData.website && (options.websiteStatus !== false || options.publicContacts)) {
    inspectWebsite(itemData.website, options, itemData.phone).then((insights) => {
      const index = scrapedData.findIndex((item) => item.mapsUrl === itemData.mapsUrl && item.name === itemData.name);
      if (index === -1) return;
      if (options.websiteStatus !== false) {
        scrapedData[index].webStatus = insights.status;
      }
      if (options.publicContacts) {
        scrapedData[index].emails = insights.emails;
        scrapedData[index].additionalPhones = insights.additionalPhones;
        scrapedData[index].socialProfiles = insights.socialProfiles;
      }
      persistScrapedData().catch((error) => {
        console.error("[Maps Scraper BG] No se pudieron guardar los resultados de la sesión:", error);
      });

      chrome.runtime.sendMessage({
        action: "itemUpdatedBroadcast",
        data: scrapedData[index],
        index
      }).catch(() => {});
    }).catch((error) => {
      console.error(`[Maps Scraper BG] No se pudo enriquecer ${itemData.website}:`, error);
    });
  }

  return { status: "stored" };
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    startCurrentBatchQuery(tabId).catch((error) => {
      console.error("[Maps Scraper BG] No se pudo iniciar una consulta del lote:", error);
      failScrapeBatch(error);
    });
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  batchInitialization.then(() => {
    if (scrapeBatch && tabId === scrapeBatch.tabId) {
      return failScrapeBatch(new Error("Se cerró la pestaña dedicada al lote."));
    }
  });
});

async function startScrapeBatch(queries, options) {
  await batchInitialization;
  if (!Array.isArray(queries) || queries.length === 0) {
    throw new Error("Añade al menos una consulta antes de iniciar.");
  }
  if (scrapeBatch) {
    throw new Error("Ya hay un lote en ejecución. Deténlo antes de iniciar otro.");
  }

  const cleanQueries = queries
    .map((item) => ({
      query: typeof item?.query === "string" ? item.query.trim() : ""
    }))
    .filter((item) => item.query);
  if (!cleanQueries.length) {
    throw new Error("Las consultas no contienen términos válidos.");
  }

  const tab = await chrome.tabs.create({
    url: getBatchQueryUrl(cleanQueries[0].query),
    active: true
  });
  if (typeof tab.id !== "number") {
    throw new Error("Chrome no devolvió el identificador de la pestaña del lote.");
  }

  scrapeBatch = {
    queries: cleanQueries,
    options: options || {},
    index: 0,
    tabId: tab.id,
    started: false
  };
  try {
    await saveScrapeBatch();
  } catch (error) {
    scrapeBatch = null;
    await chrome.tabs.remove(tab.id).catch((removeError) => {
      console.warn("[Maps Scraper BG] No se pudo cerrar la pestaña tras fallar el inicio:", removeError);
    });
    throw error;
  }

  isScraping = true;
  startCurrentBatchQuery(tab.id).catch((error) => {
    console.error("[Maps Scraper BG] No se pudo iniciar la primera consulta:", error);
    failScrapeBatch(error);
  });
  return { status: "started", total: cleanQueries.length };
}

function getBatchQueryUrl(query) {
  return `https://www.google.com/maps/search/${encodeURIComponent(query)}`;
}

async function saveScrapeBatch() {
  await chrome.storage.session.set({ [BATCH_STORAGE_KEY]: scrapeBatch });
}

async function startCurrentBatchQuery(tabId) {
  await batchInitialization;
  if (!scrapeBatch || tabId !== scrapeBatch.tabId || scrapeBatch.started || batchStarting) {
    return;
  }

  batchStarting = true;
  const query = scrapeBatch.queries[scrapeBatch.index];
  try {
    let response = null;
    let lastError = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        response = await chrome.tabs.sendMessage(tabId, {
          action: "startScraping",
          delay: scrapeBatch.options.delay,
          options: scrapeBatch.options
        });
        if (response?.status === "started") break;
        lastError = new Error("El content script no confirmó el inicio.");
      } catch (error) {
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }

    if (response?.status !== "started") {
      throw new Error(`No se pudo iniciar «${query.query}»: ${lastError?.message || "sin respuesta del scraper"}`);
    }

    scrapeBatch.started = true;
    isScraping = true;
    await saveScrapeBatch();
    chrome.runtime.sendMessage({
      action: "batchProgress",
      index: scrapeBatch.index + 1,
      total: scrapeBatch.queries.length,
      query: query.query
    }).catch(() => {});
  } finally {
    batchStarting = false;
  }
}

async function advanceScrapeBatch() {
  await batchInitialization;
  if (!scrapeBatch) {
    isScraping = false;
    return { status: "finished" };
  }

  scrapeBatch.index += 1;
  if (scrapeBatch.index >= scrapeBatch.queries.length) {
    scrapeBatch = null;
    isScraping = false;
    await chrome.storage.session.remove(BATCH_STORAGE_KEY);
    chrome.action.setBadgeText({ text: "OK" });
    chrome.action.setBadgeBackgroundColor({ color: "#10b981" });
    chrome.runtime.sendMessage({ action: "batchFinished" }).catch(() => {});
    return { status: "finished" };
  }

  scrapeBatch.started = false;
  await saveScrapeBatch();
  const query = scrapeBatch.queries[scrapeBatch.index];
  await chrome.tabs.update(scrapeBatch.tabId, { url: getBatchQueryUrl(query.query) });
  chrome.runtime.sendMessage({
    action: "batchProgress",
    index: scrapeBatch.index + 1,
    total: scrapeBatch.queries.length,
    query: query.query
  }).catch(() => {});
  return { status: "advanced", index: scrapeBatch.index + 1 };
}

async function stopScrapeBatch() {
  await batchInitialization;
  if (scrapeBatch?.tabId) {
    await chrome.tabs.sendMessage(scrapeBatch.tabId, { action: "stopScraping" }).catch((error) => {
      console.warn("[Maps Scraper BG] No se pudo notificar la detención al content script:", error);
    });
  }
  scrapeBatch = null;
  batchStarting = false;
  isScraping = false;
  await chrome.storage.session.remove(BATCH_STORAGE_KEY);
  chrome.action.setBadgeText({ text: "" });
  return { status: "stopped" };
}

async function failScrapeBatch(error) {
  if (!scrapeBatch) return;
  const tabId = scrapeBatch.tabId;
  scrapeBatch = null;
  batchStarting = false;
  isScraping = false;
  await chrome.storage.session.remove(BATCH_STORAGE_KEY);
  chrome.action.setBadgeText({ text: "" });
  chrome.runtime.sendMessage({
    action: "scrapingError",
    message: error.message
  }).catch(() => {});
  if (typeof tabId === "number") {
    chrome.tabs.sendMessage(tabId, { action: "stopScraping" }).catch(() => {});
  }
}

/**
 * Consulta el sitio desde background y recopila las señales solicitadas por el usuario.
 * Detecta sitios inactivos, bloqueos de Cloudflare/WAF y dominios parqueados en GoDaddy.
 * 
 * @param {string} url - URL del sitio web a verificar
 * @returns {Promise<object>} Estado del sitio y, cuando se solicita, contactos públicos encontrados.
 */
async function inspectWebsite(url, options = {}, primaryPhone = "") {
  const emptyInsights = {
    status: options.websiteStatus === false ? "No verificado" : "Inactiva / Caída",
    emails: "",
    additionalPhones: "",
    socialProfiles: ""
  };
  if (!url) return { ...emptyInsights, status: "No tiene web" };
  
  // Normalizar la URL
  let targetUrl = url.trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = "https://" + targetUrl;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000); // 7 segundos de tolerancia

  try {
    const response = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36"
      }
    });

    const htmlText = await response.text();
    let status = "Activa";

    // 1. Validar respuestas HTTP erróneas
    if (!response.ok) {
      if (response.status === 403) {
        status = "Bloqueada (403)";
      } else {
        status = `Error HTTP: ${response.status}`;
      }
    } else {
      const cleanHtml = htmlText.toLowerCase();

      if (cleanHtml.includes("sorry, you have been blocked") ||
          (cleanHtml.includes("cloudflare") && cleanHtml.includes("attention required")) ||
          cleanHtml.includes("access denied") ||
          cleanHtml.includes("security checkpoint") ||
          cleanHtml.includes("blocked by security policy") ||
          cleanHtml.includes("you have been blocked")) {
        status = "Bloqueada (Cloudflare/WAF)";
      } else if (cleanHtml.includes("godaddy") ||
          cleanHtml.includes("domain is for sale") ||
          cleanHtml.includes("este dominio está en venta") ||
          cleanHtml.includes("dan.com") ||
          cleanHtml.includes("this domain is parked") ||
          cleanHtml.includes("domainsales") ||
          cleanHtml.includes("parked free, courtesy of godaddy")) {
        status = "Parking (GoDaddy/Venta)";
      }
    }

    const insights = options.publicContacts
      ? await collectPublicContacts(htmlText, targetUrl, primaryPhone)
      : { emails: "", additionalPhones: "", socialProfiles: "" };
    return { status, ...insights };
  } catch (err) {
    console.log(`[Maps Scraper BG] Error verificando ${targetUrl}:`, err.message);

    if (err.name === 'AbortError') {
      return { ...emptyInsights, status: "Timeout (Inactiva)" };
    }
    return emptyInsights;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function collectPublicContacts(html, pageUrl, primaryPhone) {
  const emails = new Set((html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])
    .map((email) => email.replace(/[.,;:]+$/, ""))
    .filter((email) => !email.includes("example.")));
  const phones = new Set();
  const normalizedPrimaryPhone = String(primaryPhone || "").replace(/\D/g, "");
  const socials = new Set();
  const socialDomains = /^(?:www\.)?(?:instagram\.com|facebook\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com)$/i;
  const links = Array.from(html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi));
  let contactUrl = "";

  for (const match of links) {
    const href = (match[1] || match[2] || match[3] || "").replace(/&amp;/g, "&").trim();
    if (!href) continue;

    if (/^tel:/i.test(href)) {
      const phone = href.slice(4).replace(/[^\d+]/g, "");
      const normalizedPhone = phone.replace(/\D/g, "");
      if (normalizedPhone.length >= 7 && normalizedPhone !== normalizedPrimaryPhone) phones.add(phone);
      continue;
    }

    let resolvedUrl;
    try {
      resolvedUrl = new URL(href, pageUrl);
    } catch {
      continue;
    }

    if (socialDomains.test(resolvedUrl.hostname)) {
      socials.add(resolvedUrl.href.split("?")[0].replace(/\/$/, ""));
      continue;
    }

    const path = resolvedUrl.pathname.toLowerCase();
    if (!contactUrl && resolvedUrl.origin === new URL(pageUrl).origin &&
        /\/(?:contact|contacto|about|nosotros)(?:\/|$)/i.test(path)) {
      contactUrl = resolvedUrl.href;
    }
  }

  if (contactUrl && contactUrl !== pageUrl) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(contactUrl, { signal: controller.signal });
      if (response.ok) {
        const contactHtml = await response.text();
        for (const rawEmail of contactHtml.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []) {
          const email = rawEmail.replace(/[.,;:]+$/, "");
          if (!email.includes("example.")) emails.add(email);
        }
        for (const match of contactHtml.matchAll(/href\s*=\s*(?:"tel:([^"]*)"|'tel:([^']*)')/gi)) {
          const phone = (match[1] || match[2] || "").replace(/[^\d+]/g, "");
          const normalizedPhone = phone.replace(/\D/g, "");
          if (normalizedPhone.length >= 7 && normalizedPhone !== normalizedPrimaryPhone) phones.add(phone);
        }
        for (const match of contactHtml.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
          const href = (match[1] || match[2] || "").replace(/&amp;/g, "&");
          try {
            const resolvedUrl = new URL(href, contactUrl);
            if (socialDomains.test(resolvedUrl.hostname)) {
              socials.add(resolvedUrl.href.split("?")[0].replace(/\/$/, ""));
            }
          } catch {
            continue;
          }
        }
      }
    } catch (error) {
      console.warn(`[Maps Scraper BG] No se pudo leer la página de contacto ${contactUrl}:`, error.message);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    emails: [...emails].join("; "),
    additionalPhones: [...phones].join("; "),
    socialProfiles: [...socials].join("; ")
  };
}
