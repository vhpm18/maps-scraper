/**
 * Maps Scraper - Background Service Worker (background.js)
 * Version: 1.2.0
 * 
 * Responsabilidades:
 *   - Mantener el estado persistente del scraping (datos y flags de ejecución).
 *   - Verificar de forma asíncrona (evitando CORS) si el Sitio Web de un local
 *     está activo, caído, bloqueado por Cloudflare/WAF o parqueado en GoDaddy.
 *   - Actualizar badges.
 */

let scrapedData = [];
let isScraping = false;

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
    const itemData = message.data;
    
    // Inicializar el estado de la web en "Verificando..." si tiene una URL válida
    itemData.webStatus = itemData.website ? "Verificando..." : "No tiene web";
    
    scrapedData.push(itemData);
    console.log(`[Maps Scraper BG] Item guardado: ${itemData.name}. Total: ${scrapedData.length}`);
    
    // Retransmitir inmediatamente al popup con estado "Verificando..."
    chrome.runtime.sendMessage({
      action: "itemScrapedBroadcast",
      data: itemData,
      totalCount: scrapedData.length
    }).catch(() => {});
    
    // Iniciar verificación asíncrona si tiene sitio web
    if (itemData.website) {
      checkWebsiteStatus(itemData.website).then(status => {
        // Encontrar el item y actualizar su estado en memoria
        const index = scrapedData.findIndex(item => item.mapsUrl === itemData.mapsUrl && item.name === itemData.name);
        if (index !== -1) {
          scrapedData[index].webStatus = status;
          
          // Emitir actualización al popup en tiempo real
          chrome.runtime.sendMessage({
            action: "itemUpdatedBroadcast",
            data: scrapedData[index],
            index: index
          }).catch(() => {});
        }
      });
    }
    
    sendResponse({ status: "stored" });
    return true;
  }

  // Notificar fin de scraping desde content.js
  if (message.action === "scrapingFinished") {
    isScraping = false;
  }

  // Consultar estado de ejecución y datos guardados (popup)
  if (message.action === "getScrapedState") {
    sendResponse({ scrapedData, isScraping });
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
    scrapedData = [];
    isScraping = false;
    chrome.action.setBadgeText({ text: "" });
    sendResponse({ status: "cleared" });
    return true;
  }
});

/**
 * Realiza un fetch asíncrono en background para comprobar el estado real de la web.
 * Detecta sitios inactivos, bloqueos de Cloudflare/WAF y dominios parqueados en GoDaddy.
 * 
 * @param {string} url - URL del sitio web a verificar
 * @returns {Promise<string>} Estado de la web ("Activa", "Bloqueada (Cloudflare/WAF)", "Parking (GoDaddy/Venta)", etc.)
 */
async function checkWebsiteStatus(url) {
  if (!url) return "No tiene web";
  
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
        // User Agent real de Chrome para evitar bloqueos por bots básicos
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      }
    });

    clearTimeout(timeoutId);

    // 1. Validar respuestas HTTP erróneas
    if (!response.ok) {
      if (response.status === 403) {
        return "Bloqueada (403)";
      }
      return `Error HTTP: ${response.status}`;
    }

    const htmlText = await response.text();
    const cleanHtml = htmlText.toLowerCase();

    // 2. Detectar bloqueos de seguridad o WAF (Cloudflare, Imperva, etc.)
    if (cleanHtml.includes("sorry, you have been blocked") || 
        (cleanHtml.includes("cloudflare") && cleanHtml.includes("attention required")) ||
        cleanHtml.includes("access denied") ||
        cleanHtml.includes("security checkpoint") ||
        cleanHtml.includes("blocked by security policy") ||
        cleanHtml.includes("you have been blocked")) {
      return "Bloqueada (Cloudflare/WAF)";
    }

    // 3. Detectar dominios en venta o parking de GoDaddy
    if (cleanHtml.includes("godaddy") || 
        cleanHtml.includes("domain is for sale") || 
        cleanHtml.includes("este dominio está en venta") ||
        cleanHtml.includes("dan.com") ||
        cleanHtml.includes("this domain is parked") ||
        cleanHtml.includes("domainsales") ||
        cleanHtml.includes("parked free, courtesy of godaddy")) {
      return "Parking (GoDaddy/Venta)";
    }

    return "Activa";
  } catch (err) {
    clearTimeout(timeoutId);
    console.log(`[Maps Scraper BG] Error verificando ${targetUrl}:`, err.message);

    if (err.name === 'AbortError') {
      return "Timeout (Inactiva)";
    }
    return "Inactiva / Caída";
  }
}
