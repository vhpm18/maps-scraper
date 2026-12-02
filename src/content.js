/**
 * Maps Scraper - Content Script (content.js)
 * 
 * Inyectado en páginas de Google Maps y Google Search (incluyendo iframes).
 * Controla el ciclo de vida del scraper, realiza scrolls automáticos, clica cards
 * y extrae datos llamando al extractor.
 */

let isScraping = false;
let scrapedUrls = new Set();
let scrapeTimeout = null;
let scrapeOptions = {
  maxResults: 0,
  extractWebResults: true,
  websiteStatus: true,
  publicContacts: false
};

console.log("Content script de Maps Scraper cargado en:", window.location.href);

// Escuchar mensajes desde el Popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "ping") {
    sendResponse({
      status: "alive",
      url: window.location.href,
      isIframe: window.self !== window.top
    });
    return true;
  }
  
  if (request.action === "detectItems") {
    const cards = getCards();
    sendResponse({ count: cards.length });
    return true;
  }
  
  if (request.action === "startScraping") {
    const delay = request.delay || 3000;
    scrapeOptions = {
      ...scrapeOptions,
      ...(request.options || {}),
      maxResults: Number.isInteger(request.options?.maxResults) ? request.options.maxResults : 0
    };
    isScraping = true;
    scrapedUrls.clear();
    startScrapingLoop(delay, scrapeOptions);
    sendResponse({ status: "started" });
    return true;
  }
  
  if (request.action === "stopScraping") {
    isScraping = false;
    if (scrapeTimeout) clearTimeout(scrapeTimeout);
    sendResponse({ status: "stopped" });
    return true;
  }
});

// Obtener todas las cards visibles en la lista
function getCards() {
  const cards = document.querySelectorAll(MAPS_SELECTORS.feed.card);
  return Array.from(cards);
}

// Obtener el contenedor scrollable de la lista (Feed) de forma precisa
function getScrollableContainer() {
  let feedContainer = null;
  // Buscamos el contenedor del feed asegurándonos de que no sea parte del panel de detalles (3er div)
  for (const selector of MAPS_SELECTORS.feed.containers) {
    const elements = document.querySelectorAll(selector);
    for (const el of elements) {
      if (!el.closest('div.bJzME.Hu9e2e')) {
        feedContainer = el;
        break;
      }
    }
    if (feedContainer) break;
  }
  
  if (!feedContainer) return null;
  
  // Si el contenedor encontrado es scrollable directamente, lo usamos
  if (feedContainer.scrollHeight > feedContainer.clientHeight + 10) {
    return feedContainer;
  }
  
  // De lo contrario, buscamos el elemento scrollable real dentro de él
  const SCROLL_SELECTORS = [
    '.m6QErb.DxyBCb.kA9KIf.dS8AEf',
    '.e07Vkf.kA9KIf',
    '.e07Vkf'
  ];
  
  for (const sel of SCROLL_SELECTORS) {
    const el = feedContainer.querySelector(sel);
    if (el) {
      return el;
    }
  }
  
  return feedContainer;
}

// Bucle principal de auto-scraping
async function startScrapingLoop(delay, options) {
  let consecutiveNoNewItems = 0;
  await waitForSearchResults();
  if (!isScraping) return;
  
  while (isScraping) {
    if (options.maxResults > 0 && scrapedUrls.size >= options.maxResults) {
      isScraping = false;
      chrome.runtime.sendMessage({ action: "scrapingFinished" });
      break;
    }

    const cards = getCards();
    
    // CASO ESPECIAL: Si no hay cards en la lista (feed) pero hay un panel de detalles abierto,
    // extraemos este local único directamente (por ejemplo, si se entró desde un enlace directo).
    if (cards.length === 0) {
      console.log("[Maps Scraper] No se encontraron cards en la lista. Intentando extraer el local actualmente abierto...");
      const detailContainer = getDetailContainer();
      if (detailContainer) {
        const nameEl = detailContainer.querySelector(MAPS_SELECTORS.detail.name);
        const cardName = nameEl ? nameEl.textContent.trim() : "Local Abierto";
        
        // 1. Clicar el nombre para enfocar
        if (nameEl) {
          nameEl.click();
          await new Promise(r => setTimeout(r, 450));
        }
        
        if (options.extractWebResults) {
          await scrollDetailPanel();
          await waitForIframe();
        }
        
        // 4. Extraer datos
        const data = extractDetailData(window.location.href, options);
        if (!data.name) {
          data.name = cardName;
        }
        
        // Enviar datos
        chrome.runtime.sendMessage({ action: "itemScraped", data, options });
        chrome.runtime.sendMessage({ action: "scrapingProgress", count: 1 });
      } else {
        console.warn("[Maps Scraper] Tampoco se encontró un panel de detalles activo.");
      }
      
      isScraping = false;
      chrome.runtime.sendMessage({ action: "scrapingFinished" });
      break;
    }

    let clickedAny = false;
    
    for (let i = 0; i < cards.length; i++) {
      if (!isScraping) break;
      
      const card = cards[i];
      if (options.maxResults > 0 && scrapedUrls.size >= options.maxResults) {
        isScraping = false;
        chrome.runtime.sendMessage({ action: "scrapingFinished" });
        break;
      }

      const linkEl = card.querySelector(MAPS_SELECTORS.feed.link);
      const cardUrl = linkEl ? linkEl.href : "";
      
      // Identificador único de card: URL o combinación de nombre e índice
      const nameEl = card.querySelector(MAPS_SELECTORS.feed.name);
      const cardName = nameEl ? nameEl.textContent.trim() : `Item-${i}`;
      const uniqueId = cardUrl || `${cardName}-${i}`;
      
      if (scrapedUrls.has(uniqueId)) {
        continue;
      }
      
      // Scroll hasta la card para forzar su carga e interactuabilidad sin desplazar otros contenedores
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await new Promise(r => setTimeout(r, 600)); // Esperar scroll

      // IMPORTANTE: NO usamos linkEl.click() porque el anchor a.hfpxzc tiene un href a /maps/place/...
      // y un clic programático desencadena navegación completa (el content script muere).
      // Google Maps usa jsaction para interceptar clics de usuario reales y abrir el panel inline (SPA).
      // La solución: disparar un MouseEvent con isTrusted-like flags sobre el elemento CARD (div.Nv2PK),
      // que tiene los jsaction handlers de mouseover y click que abren el panel sin navegar.
      const clickTarget = linkEl || card;
      
      // Primero disparamos mousedown y mouseup para que jsaction registre la secuencia completa
      ['mousedown', 'mouseup', 'click'].forEach(evtName => {
        const rect = clickTarget.getBoundingClientRect();
        clickTarget.dispatchEvent(new MouseEvent(evtName, {
          bubbles: true,
          cancelable: true,
          view: window,
          button: 0,
          buttons: evtName === 'mousedown' ? 1 : 0,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }));
      });
      clickedAny = true;

      // Capturar el nombre que el panel muestra AHORA (antes de que cargue el nuevo)
      // para poder detectar cuándo realmente cambió al item recién clickeado.
      const prevDetailContainer = getDetailContainer();
      const prevPanelName = prevDetailContainer
        ? (prevDetailContainer.querySelector(MAPS_SELECTORS.detail.name)?.textContent.trim() || '')
        : '';
      console.log('[Maps Scraper] Nombre anterior en el panel:', prevPanelName || '(vacío)');

      // Esperar a que el panel cambie y muestre los datos del item recién clickeado
      await waitForDetailLoad(cardName, prevPanelName);
      

      if (options.extractWebResults) {
        await scrollDetailPanel();
        await waitForIframe();
      }
      
      // Extraer datos usando extractor.js
      const data = extractDetailData(cardUrl, options);
      
      // Fallback de nombre si falló en el panel
      if (!data.name) {
        data.name = cardName;
      }
      
      scrapedUrls.add(uniqueId);
      
      // Enviar datos recolectados al popup
      chrome.runtime.sendMessage({ action: "itemScraped", data, options });
      
      // Reportar progreso actualizado al popup
      chrome.runtime.sendMessage({ action: "scrapingProgress", count: scrapedUrls.size });

      if (options.maxResults > 0 && scrapedUrls.size >= options.maxResults) {
        isScraping = false;
        chrome.runtime.sendMessage({ action: "scrapingFinished" });
        break;
      }
      
      // Esperar el delay configurado antes de pasar al siguiente elemento
      await new Promise(r => setTimeout(r, delay));
    }
    
    if (!isScraping) break;
    
    // Si no clicamos ninguna card nueva en la vista actual, hacemos scroll down del feed para cargar más
    if (!clickedAny) {
      const container = getScrollableContainer();
      if (container) {
        const prevScrollHeight = container.scrollHeight;
        container.scrollTop = container.scrollHeight;
        
        console.log("Haciendo scroll down de la lista de resultados...");
        // Esperar la carga de nuevos resultados AJAX de Google
        await new Promise(r => setTimeout(r, 2500));
        
        if (container.scrollHeight === prevScrollHeight) {
          consecutiveNoNewItems++;
        } else {
          consecutiveNoNewItems = 0;
        }
      } else {
        consecutiveNoNewItems++;
      }
      
      // Límite de scrolls fallidos para finalizar el scraping
      if (consecutiveNoNewItems >= 3) {
        console.log("Scraping finalizado por fin de lista (límite de scroll alcanzado).");
        isScraping = false;
        chrome.runtime.sendMessage({ action: "scrapingFinished" });
        break;
      }
    }
  }
}

async function waitForSearchResults(timeout = 15000) {
  const startedAt = Date.now();
  while (isScraping && Date.now() - startedAt < timeout) {
    if (getCards().length > 0 || getDetailContainer()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

// Esperar a que el panel de detalles muestre un item DIFERENTE al que tenía antes del clic.
//
// El bug anterior: esperábamos que existiera cualquier h1 con texto, pero el panel anterior
// todavía lo tenía. Resultado: empezábamos a scrollear el panel viejo y cuando cambiaba
// al nuevo, el scroll se perdía.
//
// La solución: esperar a que el h1 sea diferente al nombre anterior (prevPanelName).
// Si prevPanelName es vacío (primer item), esperamos a que el h1 tenga cualquier texto.
function waitForDetailLoad(expectedName, prevPanelName = '', timeout = 8000) {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const selectors = MAPS_SELECTORS.detail;

    const check = () => {
      if (Date.now() - startTime > timeout) {
        console.warn('[Maps Scraper] waitForDetailLoad: timeout esperando cambio de panel.');
        resolve(false);
        return;
      }

      const container = getDetailContainer();
      const h1 = container ? container.querySelector(selectors.name) : null;
      const currentName = h1 ? h1.textContent.trim() : '';

      // Condición de éxito:
      // 1. El h1 tiene texto (panel cargado)
      // 2. El nombre es DIFERENTE al del panel anterior (confirma que ya cambió al nuevo item)
      const panelChanged = currentName.length > 0 && currentName !== prevPanelName;

      if (panelChanged) {
        console.log('[Maps Scraper] Panel actualizado al nuevo item:', currentName);
        // Pausa de estabilización para que el DOM del nuevo panel termine de renderizar
        setTimeout(() => resolve(true), 500);
      } else {
        setTimeout(check, 150);
      }
    };

    check();
  });
}

// Desplazar el panel de detalles con detección de timing.
//
// El modal de Google Maps se carga de forma asíncrona (SPA). El h1 puede aparecer
// antes de que el contenido interior esté listo para scrollear. Por eso esperamos
// activamente hasta que el contenedor de detalles exista y luego buscamos el elemento scrollable dentro de él.
async function scrollDetailPanel() {

  // ── 1. Esperar (con poll) hasta que el contenedor de detalles esté listo en el DOM ──
  const POLL_INTERVAL = 200;  // ms entre intentos
  const POLL_TIMEOUT  = 6000; // espera máxima (6s)
  const pollStart = Date.now();
  let detailContainer = null;

  while (Date.now() - pollStart < POLL_TIMEOUT) {
    detailContainer = getDetailContainer();
    if (detailContainer) break;
    await new Promise(r => setTimeout(r, POLL_INTERVAL));
  }

  if (!detailContainer) {
    console.warn('[Maps Scraper] scrollDetailPanel: Contenedor de detalles no encontrado tras', POLL_TIMEOUT, 'ms.');
    return;
  }

  // Candidatos en orden de prioridad (dentro del detailContainer)
  const SCROLL_SELECTORS = [
    '.m6QErb.DxyBCb.kA9KIf.dS8AEf',  // inner content panel
    '.m6QErb.DxyBCb.kA9KIf',          // variante sin dS8AEf
    '.e07Vkf.kA9KIf',                  // outer wrapper del modal
    '.e07Vkf',                          // outer wrapper genérico
    '.k7jAl'
  ];

  let target = null;
  let foundSel = '';

  for (const sel of SCROLL_SELECTORS) {
    const el = detailContainer.querySelector(sel);
    if (el) {
      target = el;
      foundSel = `(inside detailContainer) ${sel}`;
      break;
    }
  }

  if (!target) {
    target = detailContainer;
    foundSel = 'detailContainer itself';
  }

  console.log('[Maps Scraper] Scroll target listo:', foundSel,
    '| scrollHeight:', target.scrollHeight, '| clientHeight:', target.clientHeight);

  // Forzar foco en el target para que el navegador dirija los eventos de teclado e inputs a él
  if (typeof target.focus === 'function') {
    console.log('[Maps Scraper] Forzando foco nativo en el target de scroll.');
    target.focus();
    await new Promise(r => setTimeout(r, 100));
  }

  const STEP_PX    = 350;
  const STEP_DELAY = 150;
  const MAX_STEPS  = 25; // ~8750px máximo

  console.log('[Maps Scraper] Iniciando secuencia de scroll multi-vector (scrollTop + WheelEvent + KeyboardEvent)...');

  for (let i = 0; i < MAX_STEPS && isScraping; i++) {
    // Vector 1: Modificación directa de scrollTop (CSS overflow)
    target.scrollTop += STEP_PX;

    // Vector 2: Evento Wheel nativo sintético (jsaction de Google Maps)
    const rect = target.getBoundingClientRect();
    target.dispatchEvent(new WheelEvent('wheel', {
      deltaY: STEP_PX,
      deltaMode: 0, // DOM_DELTA_PIXEL
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: rect.left + 50,
      clientY: rect.top + 50,
    }));

    // Vector 3: Evento Keyboard nativo sintético (PageDown) para navegadores/layouts que requieran foco de teclado
    target.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'PageDown',
      keyCode: 34,
      which: 34,
      bubbles: true,
      cancelable: true
    }));

    await new Promise(r => setTimeout(r, STEP_DELAY));
  }

  // ── 4. Pausa final para que el iframe rvN3ke termine de cargarse ─────────
  await new Promise(r => setTimeout(r, 2000));
}

// Esperar a que el iframe rvN3ke tenga contenido cargado (poll con timeout)
async function waitForIframe(timeout = 8000) {
  const start = Date.now();
  const iframeSel = MAPS_SELECTORS.webResults.iframe;
  const resultSel = MAPS_SELECTORS.webResults.resultItem;

  while (Date.now() - start < timeout) {
    const detailContainer = getDetailContainer();
    const iframe = detailContainer ? detailContainer.querySelector(iframeSel) : null;
    
    if (iframe) {
      try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        const href = iframe.contentWindow?.location.href || "";
        
        // El iframe recién creado puede cargarse primero como "about:blank"
        if (doc && href && !href.includes("about:blank")) {
          // 1. Intentar selector de tarjetas integradas (.qbsh5d)
          const hasCardResults = doc.querySelector(".qbsh5d");
          if (hasCardResults) {
            console.log('[Maps Scraper] Iframe con tarjetas .qbsh5d listo.');
            return true;
          }

          // 2. Intentar selector estándar
          const hasStandardResults = doc.querySelector(resultSel);
          if (hasStandardResults) {
            console.log('[Maps Scraper] Iframe con resultados web estándar listo.');
            return true;
          }

          // 2. Intentar selector fallback 1: buscar contenedores [data-ved] que tengan enlace y título
          const elements = doc.querySelectorAll("[data-ved]");
          let hasFallbackResults = false;
          for (const el of elements) {
            const link = el.tagName === "A" ? el : el.querySelector("a[href]");
            const title = el.querySelector("h3") || el.querySelector(".vv7jci") || el.querySelector(".IP42id");
            if (link && title) {
              const linkHref = link.getAttribute("href") || "";
              if (!linkHref.startsWith("/search") && !linkHref.startsWith("javascript:") && linkHref !== "#") {
                hasFallbackResults = true;
                break;
              }
            }
          }

          if (hasFallbackResults) {
            console.log('[Maps Scraper] Iframe con resultados web (vía fallback [data-ved]) listo.');
            return true;
          }

          // 3. Intentar selector fallback 2: buscar cualquier enlace con un título interno (h3, vv7jci, etc.)
          const allLinks = doc.querySelectorAll("a[href]");
          for (const a of allLinks) {
            if (a.querySelector("h3") || a.querySelector(".vv7jci") || a.querySelector(".IP42id")) {
              const linkHref = a.getAttribute("href") || "";
              if (!linkHref.startsWith("/search") && !linkHref.startsWith("javascript:") && linkHref !== "#") {
                hasFallbackResults = true;
                break;
              }
            }
          }

          if (hasFallbackResults) {
            console.log('[Maps Scraper] Iframe con resultados web (vía fallback de enlaces) listo.');
            return true;
          }
        }
      } catch (e) {
        console.warn("[Maps Scraper] No se pudo acceder al contenido del iframe en este intento:", e.message);
      }
    }
    await new Promise(r => setTimeout(r, 400));
  }

  console.log('[Maps Scraper] waitForIframe: timeout alcanzado o iframe sin resultados legibles.');
  return false;
}
