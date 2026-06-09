/**
 * Maps Scraper - Centralized CSS Selectors (selectors.js)
 * 
 * Si Google cambia el diseño de Maps o del buscador, solo necesitás
 * actualizar este archivo para restablecer la funcionalidad.
 */

const MAPS_SELECTORS = {
  // --- Lista de resultados (Feed) ---
  feed: {
    // Contenedores comunes para la lista (Maps vs buscador con Local Finder)
    containers: [
      'div[role="feed"]',
      'div.bJzME.DsGVEb'
    ],
    // Cada elemento de la lista (card)
    card: 'div[role="article"].Nv2PK, div.Nv2PK',
    // Enlace cliqueable dentro de la card
    link: 'a.hfpxzc',
    // Nombre en la lista (para verificación rápida)
    name: 'div.qBF1Pd',
    // Valoración y cantidad de reseñas desde la card
    rating: 'span.MW4etd',
    reviews: 'span.UY7F9'
  },

  // --- Panel lateral de detalles (Detail Panel) ---
  detail: {
    // Contenedores del panel de detalles
    containers: [
      'div.bJzME.Hu9e2e',               // Local Finder en iframe / buscador
      'div[role="main"][aria-label]',   // Google Maps tradicional
      'div.m6QErb.WNBkOb.XiKgde'        // Contenedor alternativo del panel
    ],
    // Título / Nombre comercial
    name: 'h1.DUwDvf',
    // Valoración media (ej. 4.9)
    rating: 'div.F7nice span[aria-hidden="true"]',
    // Cantidad total de reseñas (ej. 142)
    reviews: 'div.F7nice span[aria-label*="reseña"], div.F7nice span[aria-label*="review"]',
    // Reseñas alternativas por texto o selector
    reviewsFallback: 'div.F7nice span[aria-label]',
    // Categoría del negocio
    category: 'button.DkEaL',
    
    // Selectores basados en data-item-id (los más robustos de Google Maps)
    address: 'button[data-item-id="address"] .Io6YTe, button[data-item-id="address"]',
    website: 'a[data-item-id="authority"] .Io6YTe, a[data-item-id="authority"]',
    phone: 'button[data-item-id^="phone:tel:"] .Io6YTe, button[data-item-id*="phone"]',
    plusCode: 'button[data-item-id="oloc"] .Io6YTe, button[data-item-id="oloc"]',
    
    // Horario de apertura (resumen)
    hours: 'button[data-item-id*="oh"] .Io6YTe, div.t39EBf .Io6YTe'
  },

  // --- Resultados web embebidos en iframe (iframe.rvN3ke) ---
  // El iframe src es relativo a google.com/search, misma origin → podemos leer contentDocument
  webResults: {
    // El iframe dentro del panel de detalles
    iframe: 'iframe.rvN3ke',
    // Cada resultado orgánico dentro del iframe
    resultItem: 'div[data-ved], div.g, div[data-sokoban-container], li.TzHB6b',
    // Título del resultado (enlace principal)
    title: 'h3',
    // URL del resultado
    link: 'a[href]',
    // Snippet / descripción
    snippet: 'div.VwiC3b, span.aCOpRe, div[data-sncf="1"], div[data-content-feature="1"]'
  }
};

// Función de utilidad para encontrar de forma segura el contenedor de detalles (3er div)
// resolviendo colisiones de clases CSS con la lista de resultados (2do div).
function getDetailContainer() {
  // 1. En Local Finder (diseño de 3 columnas), el panel de detalles es siempre div.bJzME.Hu9e2e
  const localFinderDetail = document.querySelector('div.bJzME.Hu9e2e');
  if (localFinderDetail) return localFinderDetail;

  // 2. En Google Maps tradicional, buscamos div[role="main"]
  // pero nos aseguramos de excluir cualquiera que esté dentro de la lista de resultados (div.bJzME.DsGVEb)
  const mainElements = document.querySelectorAll('div[role="main"]');
  for (const el of mainElements) {
    if (el.closest('div.bJzME.DsGVEb')) {
      continue;
    }
    // El panel de detalles legítimo siempre contiene el título (h1.DUwDvf)
    if (el.querySelector('h1.DUwDvf')) {
      return el;
    }
  }

  // 3. Fallback genérico excluyendo explícitamente la lista de resultados
  for (const selector of MAPS_SELECTORS.detail.containers) {
    const elements = document.querySelectorAll(selector);
    for (const el of elements) {
      if (!el.closest('div.bJzME.DsGVEb')) {
        return el;
      }
    }
  }

  return null;
}
