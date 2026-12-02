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

/* ── Perfiles: identidad estable e índice durable ──────────────────────────
   Cada local tiene un id derivado de su URL de Maps (`place:`, `ftid:` o
   `cid:`), no de su posición ni de su nombre. Ese id es la llave del índice
   `mapsScraper.profiles`, que guarda la decisión de prospecto, la baja manual y
   el puntero a la ficha de Chamber. El mismo índice viaja en el JSON exportado:
   por eso el archivo se puede editar y al cargarlo —en la extensión o en el
   dashboard— se ve la misma información. */

const PROFILES_KEY = "mapsScraper.profiles";
// Stores v1 (una clave suelta por local). Se migran al índice y se descartan.
const PROSPECTS_KEY = "mapsScraper.prospects";
const PROSPECT_SKIPS_KEY = "mapsScraper.prospectSkips";

/** Tokens estables que Maps pone en la URL, en orden de preferencia. */
function mapsPlaceToken(raw) {
  const url = String(raw || "").trim();
  if (!url) return "";
  // `!19s` es el place id de Google (`ChIJ…`): estable entre sesiones y exports.
  const place = (url.match(/!19s([^!?#]+)/) || [])[1];
  if (place) return "place:" + place;
  // `!1s0x…:0x…` es el ftid (feature id) del lugar.
  const ftid = (url.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i) || [])[1];
  if (ftid) return "ftid:" + ftid.toLowerCase();
  try {
    const cid = (new URL(url).searchParams.get("cid") || "").trim();
    if (cid) return "cid:" + cid;
  } catch { /* URL rara: cae al nombre */ }
  return "";
}

/**
 * Id estable del perfil. El id se deriva de la URL de Maps en cada lectura: no
 * se confía en un `id` guardado (podría venir editado a mano) y así un mismo
 * local conserva su identidad aunque se vuelva a scrapear.
 */
function stableProfileId(rec) {
  const fromUrl = mapsPlaceToken(rec && rec.mapsUrl);
  if (fromUrl) return fromUrl;
  const name = String((rec && rec.name) || "").trim().toLowerCase();
  const addr = String((rec && rec.address) || "").trim().toLowerCase();
  const merged = (name + " | " + addr).replace(/\s+/g, " ").slice(0, 300);
  return merged === " | " ? "" : "name:" + merged;
}

/** Identidad v1, solo para migrar las marcas viejas. No se escribe más. */
function legacyProspectKey(rec) {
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

function readProfiles() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILES_KEY) || "{}");
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

function writeProfiles(map) {
  try { localStorage.setItem(PROFILES_KEY, JSON.stringify(map)); return true; }
  catch { return false; }
}

/** Un perfil es prospecto solo si la marca está puesta y no hay baja manual. */
function isProspectEntry(entry) {
  return Boolean(entry) && entry.prospect === true && !entry.skippedAt;
}

function isSkippedEntry(entry) {
  return Boolean(entry) && Boolean(entry.skippedAt);
}

/** Puntero a la ficha de Chamber: lo mínimo para saber qué se revisó. */
function normalizeChamberPointer(chamber) {
  if (!chamber || typeof chamber !== "object") return null;
  const status = String(chamber.status || "").trim().slice(0, 40);
  const profileUrl = String(chamber.profileUrl || "").trim().slice(0, 2048);
  const checkedAt = String(chamber.checkedAt || "").trim().slice(0, 40);
  if (!status && !profileUrl && !checkedAt) return null;
  return { status, profileUrl, checkedAt };
}

/** Puntero de Chamber derivado de los campos de la ficha del registro. */
function chamberPointerOf(rec) {
  if (!rec) return null;
  if (typeof hasChamber === "function" && !hasChamber(rec)) return null;
  const pointer = normalizeChamberPointer({
    status: rec.chamberOfCommerceStatus || "",
    profileUrl: rec.chamberOfCommerceUrl || "",
    checkedAt: rec.chamberOfCommerceCheckedAt || ""
  });
  return pointer ? { ...pointer, status: pointer.status || "Revisado" } : null;
}

/**
 * Fecha de un puntero como número comparable. `checkedAt` normalmente es ISO,
 * pero el índice se puede editar a mano: un valor no parseable vale 0 y nunca
 * le gana a uno válido (compararlo como texto sí lo haría).
 */
function pointerTime(pointer) {
  const raw = String((pointer && pointer.checkedAt) || "").trim();
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Se queda con el puntero más nuevo: cargar un export viejo no puede borrar una
 * revisión hecha después. Empate (o fechas ilegibles) lo gana el entrante, así
 * volver a revisar el mismo perfil actualiza el estado.
 */
function newerChamberPointer(current, incoming) {
  const a = normalizeChamberPointer(current);
  const b = normalizeChamberPointer(incoming);
  if (!a) return b;
  if (!b) return a;
  return pointerTime(b) >= pointerTime(a) ? b : a;
}

/**
 * ¿La entrada del archivo es más vieja que la opinión local? Se usa para que
 * cargar un export anterior no reviva una baja (ni un desmarque) hecho después.
 * Sin fechas legibles en ambos lados no hay forma de saberlo: manda el archivo.
 */
/**
 * ¿La entrada del archivo es más vieja que la opinión local? La opinión tiene su
 * propia fecha (`opinionAt`) porque `updatedAt` cambia con cualquier escritura
 * del perfil (por ejemplo, aprender el puntero de Chamber) y entonces diría que
 * una marca vieja es nueva.
 *
 * Sin fechas legibles en ambos lados no hay evidencia de antigüedad: manda el
 * archivo, que es el documento editable.
 */
function isOlderThanLocal(prev, entry) {
  if (!prev || !entry) return false;
  const local = Date.parse(String(prev.opinionAt || ""));
  const incoming = Date.parse(String(entry.opinionAt || entry.updatedAt || ""));
  if (!Number.isFinite(local) || !Number.isFinite(incoming)) return false;
  return incoming < local;
}

/** Dos punteros son el mismo si coinciden estado, URL y fecha de revisión. */
function sameChamberPointer(a, b) {
  const left = normalizeChamberPointer(a);
  const right = normalizeChamberPointer(b);
  if (!left || !right) return !left && !right;
  return left.status === right.status &&
    left.profileUrl === right.profileUrl &&
    left.checkedAt === right.checkedAt;
}

/**
 * Id válido del índice: prefijo conocido y cuerpo no vacío. Sin esto `"cid:"` o
 * `"name: "` quedaban guardados para siempre y viajaban en cada export.
 */
function isProfileId(id) {
  const match = /^(place|ftid|cid|name):([\s\S]*)$/.exec(String(id || ""));
  if (!match) return false;
  const body = match[2].trim();
  if (!body) return false;
  return match[1] === "name" ? /[a-z0-9]/i.test(body) : !/\s/.test(body);
}

/**
 * ¿La entrada del índice dice algo sobre la marca del perfil? Un
 * `prospect: false` sin baja es "sin opinión": no marca ni desmarca.
 */
function indexEntryOpines(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (entry.prospect === true) return true;
  const skippedAt = entry.skippedAt;
  return typeof skippedAt === "string" && skippedAt.trim() !== "";
}

function blankProfile(rec, id) {
  return {
    id,
    name: String((rec && rec.name) || "").slice(0, 300),
    address: String((rec && rec.address) || "").slice(0, 500),
    prospect: false,
    skippedAt: null,
    opinionAt: null,
    chamber: null,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Guarda el puntero de Chamber de un perfil. El id se deriva de la URL, así que
 * la ficha capturada en la extensión sobrevive a un scrape nuevo y se puede
 * recuperar desde el índice al cargar otro export.
 */
function recordChamberPointer(rec, pointer) {
  const id = stableProfileId(rec);
  if (!id) return false;
  const chamber = normalizeChamberPointer(pointer);
  if (!chamber) return false;
  const profiles = readProfiles();
  const prev = profiles[id] || blankProfile(rec, id);
  profiles[id] = { ...prev, id, chamber, updatedAt: new Date().toISOString() };
  return writeProfiles(profiles);
}

/**
 * Aprende el puntero de Chamber de los registros cargados (scrape, archivo o
 * ficha guardada por el background). Es lo que permite ver en la extensión y en
 * el dashboard que un perfil ya se revisó, aunque la ficha completa no esté en
 * este lote. Devuelve cuántos perfiles actualizó, o `-1` si no pudo escribir.
 */
function syncChamberPointers(records) {
  const profiles = readProfiles();
  const at = new Date().toISOString();
  let changed = 0;
  for (const rec of records || []) {
    if (!rec || typeof rec !== "object") continue;
    const pointer = chamberPointerOf(rec);
    if (!pointer || !pointer.status) continue;
    const id = stableProfileId(rec);
    if (!id) continue;
    const prev = profiles[id] || blankProfile(rec, id);
    const current = normalizeChamberPointer(prev.chamber);
    const chamber = newerChamberPointer(current, pointer);
    if (sameChamberPointer(current, chamber)) continue;
    profiles[id] = {
      ...prev,
      id,
      name: String(rec.name || prev.name || "").slice(0, 300),
      address: String(rec.address || prev.address || "").slice(0, 500),
      chamber,
      updatedAt: at
    };
    changed += 1;
  }
  if (changed && !writeProfiles(profiles)) return -1;
  return changed;
}

/**
 * Marca o desmarca un local. Devuelve `true` solo si la escritura persistió: si
 * `localStorage` está lleno, el llamador tiene que avisar en vez de mostrar un
 * éxito que se pierde al recargar.
 */
function toggleProspect(rec, on) {
  const id = stableProfileId(rec);
  if (!id) return false;
  const profiles = readProfiles();
  const prev = profiles[id] || blankProfile(rec, id);
  const now = new Date().toISOString();
  profiles[id] = {
    ...prev,
    id,
    name: String((rec && rec.name) || prev.name || "").slice(0, 300),
    address: String((rec && rec.address) || prev.address || "").slice(0, 500),
    prospect: Boolean(on),
    skippedAt: on ? null : now,
    opinionAt: now,
    updatedAt: now
  };
  return writeProfiles(profiles);
}

/**
 * Marca como prospectos los registros cargados que no tienen sitio web.
 * Devuelve cuántos se agregaron: los que ya estaban marcados o los que el
 * usuario dio de baja a mano no cuentan. Devuelve `-1` si no se pudo escribir.
 * Con `{ force: true }` (acción explícita del usuario) las bajas se revierten.
 */
function markProspectsWithoutWebsite(records, opts) {
  const force = !!(opts && opts.force);
  const profiles = readProfiles();
  const at = new Date().toISOString();
  let added = 0;
  for (const rec of records || []) {
    if (!rec || rec.website) continue;
    if (!String(rec.name || "").trim()) continue;   // sin nombre la clave sería basura
    const id = stableProfileId(rec);
    if (!id) continue;
    const prev = profiles[id];
    if (isProspectEntry(prev)) continue;
    const override = isSkippedEntry(prev);
    if (override && !force) continue;   // respeta la baja manual
    profiles[id] = {
      ...(prev || blankProfile(rec, id)),
      id,
      name: String(rec.name || "").slice(0, 300),
      address: String(rec.address || "").slice(0, 500),
      prospect: true,
      skippedAt: null,
      // Revivir una baja desde el botón es una decisión explícita: sella la
      // fecha, si no un archivo con la baja vieja la revierte.
      opinionAt: override ? at : (prev && prev.opinionAt) || null,
      updatedAt: at
    };
    added += 1;
  }
  if (added && !writeProfiles(profiles)) return -1;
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
  const profiles = readProfiles();
  const seen = new Set();
  const seenAll = new Set();
  let withoutWebsite = 0;
  let marked = 0;
  let markedTotal = 0;
  let skipped = 0;
  for (const rec of records || []) {
    if (!rec) continue;
    const id = stableProfileId(rec);
    if (!id) continue;
    // `markedTotal` cuenta todo local marcado del conjunto cargado, tenga sitio
    // o no. El badge del popup lista exactamente eso, y las marcas que vienen de
    // un archivo exportado por el dashboard incluyen locales con sitio: sin este
    // número la nota diría 24 mientras el badge mostraba 32.
    if (!seenAll.has(id)) {
      seenAll.add(id);
      if (isProspectEntry(profiles[id])) markedTotal += 1;
    }
    if (rec.website) continue;
    if (!String(rec.name || "").trim()) continue;
    if (seen.has(id)) continue;   // un local repetido cuenta una vez
    seen.add(id);
    withoutWebsite += 1;
    if (isProspectEntry(profiles[id])) marked += 1;
    else if (isSkippedEntry(profiles[id])) skipped += 1;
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
  const profiles = readProfiles();
  const at = new Date().toISOString();
  let added = 0;
  for (const rec of records || []) {
    if (!rec || rec.prospect !== true) continue;
    if (!String(rec.name || "").trim()) continue;
    const id = stableProfileId(rec);
    if (!id) continue;
    if (isProspectEntry(profiles[id])) continue;
    profiles[id] = {
      ...(profiles[id] || blankProfile(rec, id)),
      id,
      name: String(rec.name || "").slice(0, 300),
      address: String(rec.address || "").slice(0, 500),
      prospect: true,
      skippedAt: null,
      updatedAt: at
    };
    added += 1;
  }
  if (added && !writeProfiles(profiles)) return -1;
  return added;
}

/**
 * Adopta el índice `profiles` de un documento. Es la parte que el usuario puede
 * editar a mano: `prospect: true` marca y `skippedAt` da de baja. Un
 * `prospect: false` sin `skippedAt` es "sin opinión" y no borra una marca local
 * (desmarcar requiere intención explícita). Devuelve cuántas entradas mezcló,
 * o `-1` si no se pudo persistir.
 */
function adoptProfileIndex(index, stats) {
  if (!index || typeof index !== "object" || Array.isArray(index)) return 0;
  const profiles = readProfiles();
  const at = new Date().toISOString();
  let merged = 0;
  for (const [rawId, rawEntry] of Object.entries(index)) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const id = String(rawId || "").trim();
    if (!isProfileId(id)) continue;
    const entry = rawEntry;
    const prev = profiles[id] || blankProfile(entry, id);
    const skippedAt = typeof entry.skippedAt === "string" && entry.skippedAt ? entry.skippedAt : null;
    const mark = entry.prospect === true;
    const chamber = newerChamberPointer(prev.chamber, entry.chamber);
    const opinion = indexEntryOpines(entry);
    // Una entrada sin marca, sin baja y sin puntero de Chamber no opina: no
    // puede borrar una marca local. El puntero de Chamber sí se adopta solo,
    // porque es lo que permite ver la revisión desde el otro origen.
    if (!opinion && !chamber) continue;
    const next = {
      ...prev,
      id,
      name: String(entry.name || prev.name || "").slice(0, 300),
      address: String(entry.address || prev.address || "").slice(0, 500),
      chamber: chamber || null
    };
    // Una opinión local más nueva que la entrada no se pisa: si el usuario dio
    // de baja un perfil y después carga un export anterior, la baja sigue. El
    // documento editable puede forzar el cambio quitando la fecha o poniendo
    // una `opinionAt` posterior.
    const stale = opinion && Boolean(prev.skippedAt || prev.opinionAt) && isOlderThanLocal(prev, entry);
    // Se cuenta para poder avisarlo: vetar en silencio parece "no me hizo caso".
    if (stale && stats) stats.blocked = (stats.blocked || 0) + 1;
    if (opinion && !stale) {
      // La baja manda: un perfil dado de baja no queda marcado aunque la
      // entrada traiga `prospect: true` y `skippedAt` a la vez.
      const nextProspect = skippedAt ? false : mark;
      const changed = nextProspect !== prev.prospect || skippedAt !== prev.skippedAt;
      next.prospect = nextProspect;
      next.skippedAt = skippedAt;
      // La fecha solo se mueve cuando la opinión cambia: leer el mismo archivo
      // dos veces no puede reescribir el perfil. Sin fecha en el archivo queda
      // `null` (inventar "ahora" rompería la idempotencia).
      next.opinionAt = changed ? (entry.opinionAt || entry.updatedAt || null) : (prev.opinionAt || null);
    }
    // Sin cambios reales no se reescribe ni se cuenta: cargar el mismo archivo
    // dos veces tiene que ser idempotente.
    const before = Object.hasOwn(profiles, id) ? profiles[id] : null;
    const same = before &&
      before.prospect === next.prospect &&
      before.skippedAt === next.skippedAt &&
      (before.opinionAt || null) === (next.opinionAt || null) &&
      sameChamberPointer(before.chamber, next.chamber) &&
      before.name === next.name &&
      before.address === next.address;
    if (same) continue;
    profiles[id] = { ...next, updatedAt: at };
    merged += 1;
  }
  if (merged && !writeProfiles(profiles)) return -1;
  return merged;
}

/**
 * Migra los stores v1 (`prospects` + `prospectSkips`, con claves derivadas de
 * la URL) al índice por id. Corre al cargar un documento, porque para traducir
 * la clave vieja hace falta el registro. Los stores viejos se borran solo
 * después de persistir el índice. Devuelve cuántas claves migró, o `-1`.
 */
function migrateLegacyProspectStores(records) {
  let oldProspects = null;
  let oldSkips = null;
  try { oldProspects = JSON.parse(localStorage.getItem(PROSPECTS_KEY) || "null"); } catch { oldProspects = null; }
  try { oldSkips = JSON.parse(localStorage.getItem(PROSPECT_SKIPS_KEY) || "null"); } catch { oldSkips = null; }
  const hasProspects = oldProspects && typeof oldProspects === "object" && !Array.isArray(oldProspects);
  const hasSkips = oldSkips && typeof oldSkips === "object" && !Array.isArray(oldSkips);
  if (!hasProspects && !hasSkips) return 0;

  const profiles = readProfiles();
  const at = new Date().toISOString();
  const consumedProspects = new Set();
  const consumedSkips = new Set();
  let migrated = 0;
  for (const rec of records || []) {
    if (!rec) continue;
    const legacy = legacyProspectKey(rec);
    const id = stableProfileId(rec);
    if (!legacy || !id) continue;
    const marked = Boolean(hasProspects) && Object.hasOwn(oldProspects, legacy);
    const skipped = Boolean(hasSkips) && Object.hasOwn(oldSkips, legacy);
    if (!marked && !skipped) continue;
    if (marked) consumedProspects.add(legacy);
    if (skipped) consumedSkips.add(legacy);
    const prev = profiles[id] || blankProfile(rec, id);
    // Una decisión ya tomada en el índice v2 (marcar, desmarcar o dar de baja)
    // manda sobre la clave vieja: si la migración no llegó a escribirse y el
    // usuario cambió de opinión después, la próxima carga no puede revivirla.
    // Un auto-marcado de un local sin web no cuenta como opinión.
    if (prev.skippedAt || prev.opinionAt) continue;
    profiles[id] = {
      ...prev,
      id,
      name: String(rec.name || prev.name || "").slice(0, 300),
      address: String(rec.address || prev.address || "").slice(0, 500),
      // `prospects` y `prospectSkips` pueden tener la misma clave: la baja gana
      // y el perfil no puede quedar marcado y de baja a la vez.
      prospect: marked && !skipped,
      skippedAt: skipped ? String((oldSkips[legacy] && oldSkips[legacy].at) || at) : null,
      opinionAt: at,
      updatedAt: at
    };
    migrated += 1;
  }
  if (migrated && !writeProfiles(profiles)) return -1;
  // Solo se descartan las claves ya consumidas. Las de locales que no vinieron
  // en este lote esperan al próximo export: borrarlas enteras perdería marcas
  // de una instalación con más perfiles que el archivo que se acaba de cargar.
  // También se descartan las que no se aplicaron porque el índice ya opinaba.
  dropLegacyKeys(PROSPECTS_KEY, oldProspects, consumedProspects);
  dropLegacyKeys(PROSPECT_SKIPS_KEY, oldSkips, consumedSkips);
  return migrated;
}

/** Borra del store viejo solo las claves ya migradas (y el store si queda vacío). */
function dropLegacyKeys(key, source, consumed) {
  if (!source || !consumed.size) return;
  try {
    for (const legacy of consumed) delete source[legacy];
    if (Object.keys(source).length) localStorage.setItem(key, JSON.stringify(source));
    else localStorage.removeItem(key);
  } catch { /* si no se puede escribir, la próxima migración es idempotente */ }
}

/**
 * Aplica el índice a los registros cargados: les pone el `id`, restaura la
 * marca de prospecto y, si el registro no trae ficha de Chamber, al menos el
 * puntero (`status`/`profileUrl`/`checkedAt`) que guarda el índice.
 */
function mergeProfilesIntoRecords(records, profiles) {
  const map = profiles || readProfiles();
  const out = [];
  for (const rec of records || []) {
    if (!rec || typeof rec !== "object") continue;
    const id = stableProfileId(rec);
    const next = id ? { ...rec, id } : { ...rec };
    const entry = id ? map[id] : null;
    if (isProspectEntry(entry)) next.prospect = true;
    else if (next.prospect !== true) delete next.prospect;
    if (entry && entry.chamber && !next.chamberOfCommerceStatus) {
      const chamber = normalizeChamberPointer(entry.chamber);
      if (chamber && chamber.status) next.chamberOfCommerceStatus = chamber.status;
      if (chamber && chamber.profileUrl && !next.chamberOfCommerceUrl) next.chamberOfCommerceUrl = chamber.profileUrl;
      if (chamber && chamber.checkedAt && !next.chamberOfCommerceCheckedAt) next.chamberOfCommerceCheckedAt = chamber.checkedAt;
    }
    out.push(next);
  }
  return out;
}

/**
 * Índice del documento: una entrada por perfil conocido (de los registros y del
 * store). Es lo que hace que el archivo diga lo mismo en cualquier lado.
 */
function buildProfilesIndex(records, profiles) {
  const map = profiles || readProfiles();
  const index = {};
  const at = new Date().toISOString();
  for (const rec of records || []) {
    if (!rec || typeof rec !== "object") continue;
    const id = stableProfileId(rec);
    if (!id) continue;
    const entry = map[id] || null;
    index[id] = {
      id,
      name: String(rec.name || (entry && entry.name) || "").slice(0, 300),
      address: String(rec.address || (entry && entry.address) || "").slice(0, 500),
      prospect: isProspectEntry(entry),
      skippedAt: (entry && entry.skippedAt) || null,
      opinionAt: (entry && entry.opinionAt) || null,
      chamber: (entry && normalizeChamberPointer(entry.chamber)) || chamberPointerOf(rec),
      updatedAt: (entry && entry.updatedAt) || rec.scrapedAt || at
    };
  }
  // Perfiles guardados que no están en este lote: también viajan, para no
  // perder la marca ni el puntero de Chamber al exportar un scrape más chico.
  for (const [id, entry] of Object.entries(map)) {
    if (index[id] || !isProfileId(id)) continue;
    index[id] = {
      id,
      name: String((entry && entry.name) || "").slice(0, 300),
      address: String((entry && entry.address) || "").slice(0, 500),
      prospect: isProspectEntry(entry),
      skippedAt: (entry && entry.skippedAt) || null,
      opinionAt: (entry && entry.opinionAt) || null,
      chamber: (entry && normalizeChamberPointer(entry.chamber)) || null,
      updatedAt: (entry && entry.updatedAt) || at
    };
  }
  return index;
}

/**
 * Documento exportable v2: `profiles` (índice editable) + `results` (los
 * locales con su `id`). Es el mismo builder en la extensión y en el dashboard,
 * así el archivo que baja cada uno se puede abrir en el otro sin perder nada.
 */
function buildExportDocument(records, meta) {
  const profiles = buildProfilesIndex(records);
  const results = (records || []).map((rec) => {
    if (!rec || typeof rec !== "object") return rec;
    const out = {};
    for (const [key, value] of Object.entries(rec)) {
      if (!key.startsWith("_")) out[key] = value;   // campos internos de la UI
    }
    const id = stableProfileId(out);
    if (!id) { delete out.id; return out; }
    out.id = id;
    const entry = profiles[id];
    // Una sola fuente por hecho: la marca se exporta desde el índice.
    if (entry && entry.prospect === true && !entry.skippedAt) out.prospect = true;
    else delete out.prospect;
    return out;
  });
  return {
    schemaVersion: 2,
    meta: { ...(meta || {}), count: results.length },
    profiles,
    results
  };
}

/**
 * Pipeline único de carga (v1 y v2): migra los stores viejos, adopta el índice
 * `profiles`, adopta las marcas de fila, marca los locales sin web y devuelve
 * los registros con su id. Devuelve `null` si el documento no tiene la forma de
 * un export. Con `{ persist: false }` (demo) no toca el store.
 */
function prepareImportedRecords(payload, opts) {
  const persist = !(opts && opts.persist === false);
  const autoMark = !(opts && opts.autoMark === false);
  const records = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.results) ? payload.results : null;
  if (!records) return null;
  if (!persist) {
    return { records: mergeProfilesIntoRecords(records, {}), adopted: 0, indexAdopted: 0, blocked: 0, autoMarked: 0, migrated: 0, storageFailed: false };
  }
  const migrated = migrateLegacyProspectStores(records);
  // El índice del archivo manda sobre la marca de la fila. En un documento v2
  // las filas cubiertas por una entrada que opina (`prospect: true` o
  // `skippedAt`) no se adoptan por separado: si el índice dice `skippedAt`, un
  // `prospect: true` heredado en `results` no puede revivir la baja. Las filas
  // fuera del índice, o cubiertas por una entrada "sin opinión", siguen
  // funcionando como antes.
  const opinionIds = payload && payload.profiles && !Array.isArray(payload.profiles)
    ? new Set(Object.entries(payload.profiles)
      .filter(([id, entry]) => isProfileId(id) && indexEntryOpines(entry))
      .map(([id]) => id))
    : null;
  const rowRecords = opinionIds
    ? records.filter((rec) => !opinionIds.has(stableProfileId(rec)))
    : records;
  const adopted = adoptProspectFlags(rowRecords);
  const indexStats = { blocked: 0 };
  const indexAdopted = payload && payload.profiles ? adoptProfileIndex(payload.profiles, indexStats) : 0;
  const autoMarked = autoMark ? markProspectsWithoutWebsite(records) : 0;
  const merged = mergeProfilesIntoRecords(records);
  const chamberSynced = syncChamberPointers(merged);
  return {
    records: merged,
    adopted,
    indexAdopted,
    blocked: indexStats.blocked,
    autoMarked,
    migrated,
    storageFailed: migrated === -1 || indexAdopted === -1 || adopted === -1 ||
      autoMarked === -1 || chamberSynced === -1
  };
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

function normalizeRecord(raw, profiles) {
  const rec = { ...raw };
  delete rec.prospect; // la marca vive en el store, no en el registro de entrada
  const st = classifyStatus(rec);
  const id = stableProfileId(rec);
  const map = profiles || readProfiles();
  return {
    ...rec,
    ...(id ? { id } : {}),
    _status: st,
    _qual: qualify(rec, st),
    _webResults: parseWebResults(rec.webResults),
    _hours: hoursText(rec.hours),
    _kind: siteKind(rec.website),
    _prospect: isProspectEntry(id ? map[id] : null)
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
