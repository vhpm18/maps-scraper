/**
 * Maps Scraper - Data Extractor (extractor.js)
 * 
 * Extrae la información estructurada del panel lateral de detalles de Google Maps / Local Finder.
 */

function extractDetailData(cardUrl = "", options = {}) {
  const selectors = MAPS_SELECTORS.detail;
  
  // Buscar el contenedor del panel lateral activo de manera segura
  const panel = getDetailContainer();
  
  // Si no hay panel, buscar en todo el documento como último recurso
  const root = panel || document;

  // 1. Nombre
  const nameEl = root.querySelector(selectors.name);
  const name = nameEl ? nameEl.textContent.trim() : "";

  // 2. Rating (Valoración)
  const ratingEl = root.querySelector(selectors.rating);
  let rating = ratingEl ? ratingEl.textContent.trim() : "";
  // Reemplazar coma por punto por si viene en español (ej. "4,9" -> "4.9")
  rating = rating.replace(",", ".");

  // 3. Cantidad de Reseñas
  let reviews = "";
  const reviewsEl = root.querySelector(selectors.reviews) || root.querySelector(selectors.reviewsFallback);
  if (reviewsEl) {
    const text = reviewsEl.textContent || "";
    // Extraer solo dígitos del texto (ej. "(142)" o "142 reseñas" -> "142")
    const match = text.match(/\d+([\d,.]*)?/);
    if (match) {
      reviews = match[0].replace(/[,.]/g, ""); // Quitar separadores de miles
    }
  }

  // 4. Categoría
  const catEl = root.querySelector(selectors.category);
  const category = catEl ? catEl.textContent.trim() : "";

  // Helper para extraer texto de elementos data-item-id
  function getElementText(selector) {
    const el = root.querySelector(selector);
    if (!el) return "";
    
    // Google Maps suele estructurar el texto dentro de una clase .Io6YTe o similar
    const inner = el.querySelector(".Io6YTe");
    if (inner) return inner.textContent.trim();
    
    // Si no tiene .Io6YTe, usar el texto directo del elemento
    return el.textContent.trim();
  }

  // 5. Dirección
  const address = getElementText(selectors.address);

  // 6. Sitio Web
  let website = "";
  const webEl = root.querySelector(selectors.website);
  if (webEl) {
    website = webEl.getAttribute("href") || "";
    if (website) {
      // Limpiar URL si pasa a través del redireccionador de Google
      try {
        const urlObj = new URL(website, window.location.origin);
        if (urlObj.hostname.includes("google.com") && urlObj.pathname.includes("url")) {
          const qParam = urlObj.searchParams.get("q");
          if (qParam) website = qParam;
        }
      } catch (e) {
        // Ignorar error de url
      }
    } else {
      website = getElementText(selectors.website);
    }
  }

  // 7. Teléfono
  const phone = getElementText(selectors.phone);

  // 8. Plus Code
  const plusCode = getElementText(selectors.plusCode);

  // 9. Horarios
  const hours = getElementText(selectors.hours);

  // 10. URL de Maps (priorizar el de la card si existe)
  let mapsUrl = cardUrl;
  if (!mapsUrl) {
    try {
      mapsUrl = window.top.location.href;
    } catch (e) {
      mapsUrl = window.location.href;
    }
  }

  // 11. Resultados web del iframe rvN3ke
  const webResults = options.extractWebResults === false
    ? ""
    : extractWebResults(panel || document);

  return {
    name,
    rating,
    reviews,
    category,
    address,
    website,
    webStatus: "",
    phone,
    additionalPhones: "",
    emails: "",
    socialProfiles: "",
    plusCode,
    hours,
    mapsUrl,
    webResults,
    scrapedAt: new Date().toISOString()
  };
}

/**
 * Extrae los resultados orgánicos del iframe rvN3ke que Google incrusta
 * en el panel de detalles de Google Maps / Local Finder.
 *
 * El iframe tiene src relativo a google.com → misma origin → podemos leer
 * contentDocument sin restricciones de CORS.
 *
 * @param {Element} root - El panel de detalles donde buscar el iframe
 * @returns {string} Resultados formateados como "Título | URL | Snippet" separados por " ;; "
 */
function extractWebResults(root) {
  const sel = MAPS_SELECTORS.webResults;
  const results = [];

  try {
    // Buscar en el nodo raíz y también en el document completo
    const searchIn = root && root !== document ? [root, document] : [document];

    let iframeEl = null;
    for (const ctx of searchIn) {
      iframeEl = ctx.querySelector(sel.iframe);
      if (iframeEl) break;
    }

    if (!iframeEl) {
      console.log("[Maps Scraper] extractWebResults: No se encontró el iframe rvN3ke.");
      return "";
    }

    const iframeDoc = iframeEl.contentDocument || iframeEl.contentWindow?.document;
    if (!iframeDoc) {
      console.log("[Maps Scraper] extractWebResults: No se puede acceder al document del iframe.");
      return "";
    }

    const iframeHref = iframeEl.contentWindow?.location.href || "";
    console.log("[Maps Scraper] extractWebResults: iframe href =", iframeHref);

    // 1. Intentar buscar tarjetas con el nuevo layout integrado .qbsh5d (g-card-section)
    const qbCards = iframeDoc.querySelectorAll(".qbsh5d");
    if (qbCards.length > 0) {
      console.log(`[Maps Scraper] extractWebResults: Detectadas ${qbCards.length} tarjetas .qbsh5d en el iframe.`);
      const limit = Math.min(qbCards.length, 5);
      for (let i = 0; i < limit; i++) {
        const card = qbCards[i];
        
        // Extraer Título (desde la clase ptRkwd o role="heading")
        const titleEl = card.querySelector(".ptRkwd") || card.querySelector("[role='heading']");
        const title = titleEl ? cleanTextContent(titleEl) : "";
        
        // Extraer URL (desde el alt del favicon img.l5D6lb o el texto del span.CIdPsb)
        const imgEl = card.querySelector("img.l5D6lb");
        const spanEl = card.querySelector(".CIdPsb");
        let url = "";
        
        if (imgEl && imgEl.getAttribute("alt")) {
          url = imgEl.getAttribute("alt").trim();
        } else if (spanEl) {
          url = spanEl.textContent.trim();
        }
        
        // Limpiar breadcrumbs del URL si los hay (ej. "https://site.com › c...")
        if (url.includes(" › ")) {
          url = url.split(" › ")[0].trim();
        }
        
        // Extraer Snippet (desde la descripción .GhV79b o el segundo g-card-section)
        const snipEl = card.querySelector(".GhV79b") || card.querySelectorAll("g-card-section")[1];
        const snippet = snipEl ? cleanTextContent(snipEl) : "";
        
        if (title || url) {
          results.push(`${title} | ${url} | ${snippet}`);
        }
      }
      
      if (results.length > 0) {
        console.log(`[Maps Scraper] Extrayendo ${results.length} resultados del iframe (vía tarjetas .qbsh5d).`);
        return results.join(" ;; ");
      }
    }

    // 2. Intentar obtener items con los selectores estándar
    let items = Array.from(iframeDoc.querySelectorAll(sel.resultItem));
    
    // Fallback 1: Buscar contenedores [data-ved] que tengan enlace y título (Google search integrated style)
    if (items.length === 0) {
      console.log("[Maps Scraper] extractWebResults: No se encontraron items estándar. Buscando [data-ved]...");
      const elements = iframeDoc.querySelectorAll("[data-ved]");
      for (const el of elements) {
        const link = el.tagName === "A" ? el : el.querySelector("a[href]");
        const title = el.querySelector("h3") || el.querySelector(".vv7jci") || el.querySelector(".IP42id");
        if (link && title) {
          const href = link.getAttribute("href") || "";
          if (!href.startsWith("/search") && !href.startsWith("javascript:") && href !== "#") {
            if (!items.includes(el)) {
              items.push(el);
            }
          }
        }
      }
    }

    // Fallback 2: Buscar enlaces que contengan un h3 o elementos de título comunes en búsqueda integrada
    if (items.length === 0) {
      console.log("[Maps Scraper] extractWebResults: No se encontraron items [data-ved]. Intentando fallback de links...");
      const allLinks = iframeDoc.querySelectorAll("a[href]");
      for (const a of allLinks) {
        if (a.querySelector("h3") || a.querySelector(".vv7jci") || a.querySelector(".IP42id") || a.querySelector("[role='heading']")) {
          const href = a.getAttribute("href") || "";
          if (!href.startsWith("/search") && !href.startsWith("javascript:") && href !== "#") {
            items.push(a);
          }
        }
      }
    }

    if (items.length === 0) {
      console.log("[Maps Scraper] extractWebResults: No se detectaron resultados de búsqueda en el iframe.");
      return "";
    }

    console.log(`[Maps Scraper] Extrayendo ${items.length} resultados del iframe.`);
    const limit = Math.min(items.length, 5);
    for (let i = 0; i < limit; i++) {
      const item = items[i];

      const titleEl = item.querySelector(sel.title) || item.querySelector("h3") || item;
      // Si el item mismo es un anchor, usarlo; de lo contrario buscar el anchor adentro
      const linkEl  = (item.tagName === "A" && item.getAttribute("href")) ? item : item.querySelector(sel.link);
      const snipEl  = item.querySelector(sel.snippet) || item.querySelector(".MUxGbd") || item.querySelector(".yDsk9d") || item.querySelector(".VwiC3b");

      const title   = titleEl ? cleanTextContent(titleEl) : "";
      let   url     = linkEl  ? (linkEl.getAttribute("href") || "") : "";
      const snippet = snipEl  ? cleanTextContent(snipEl) : "";

      // Decodificar redirect de Google si aplica
      if (url.includes("/url?") || url.includes("google.com/url?")) {
        try {
          const urlObj = new URL(url, window.location.origin);
          const qParam = urlObj.searchParams.get("q");
          if (qParam) url = qParam;
        } catch (e) {}
      }

      if (url.startsWith("/search") || url.startsWith("javascript") || url === "#") {
        url = "";
      }

      if (title || url) {
        results.push(`${title} | ${url} | ${snippet}`);
      }
    }
  } catch (err) {
    console.warn("[Maps Scraper] Error extrayendo del iframe:", err.message);
  }

  return results.join(" ;; ");
}

/**
 * Extrae el textContent de un elemento eliminando previamente las
 * etiquetas de <style>, <script>, <noscript> y <svg> para evitar
 * que el CSS o código inline ensucie los textos del excel.
 *
 * @param {Element} element - El elemento del DOM a limpiar
 * @returns {string} El texto del elemento limpio y normalizado
 */
function cleanTextContent(element) {
  if (!element) return "";
  
  // Clonar el nodo para no mutar el DOM de Google Maps
  const clone = element.cloneNode(true);
  
  // Buscar y remover elementos que no son texto de usuario
  const garbage = clone.querySelectorAll("style, script, noscript, svg, iframe");
  garbage.forEach(el => el.remove());
  
  // Retornar el texto recortando espacios múltiples
  return clone.textContent.replace(/\s+/g, " ").trim();
}
