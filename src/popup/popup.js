/**
 * Maps Scraper - Popup Script (popup.js)
 * 
 * Gestiona la interfaz de usuario del Popup, coordina el scraping enviando
 * mensajes al content script, inicializa Handsontable y exporta CSV/XLSX.
 */

let hot = null;
let scrapedData = [];
let activeTabId = null;
let activeTabUrl = "";

// Columnas de datos a extraer y mostrar
const columnsDef = [
  { data: "name", title: "Nombre" },
  { data: "rating", title: "Valoración" },
  { data: "reviews", title: "Reseñas" },
  { data: "category", title: "Categoría" },
  { data: "address", title: "Dirección" },
  { data: "website", title: "Sitio Web" },
  { data: "webStatus", title: "Estado Web" },
  { data: "phone", title: "Teléfono" },
  { data: "plusCode", title: "Plus Code" },
  { data: "hours", title: "Horarios" },
  { data: "webResults", title: "Resultados Web" },
  { data: "mapsUrl", title: "URL de Maps" },
  { data: "scrapedAt", title: "Fecha Captura" }
];

document.addEventListener("DOMContentLoaded", () => {
  initUI();
  initHandsontable();
  detectActiveTabAndPing();
});

// Inicializar elementos de UI y Listeners
function initUI() {
  const delayInput = document.getElementById("delayInput");
  const delayVal = document.getElementById("delayVal");
  
  // Slider de delay
  delayInput.addEventListener("input", (e) => {
    delayVal.textContent = `${e.target.value}s`;
  });

  // Botones de acción
  document.getElementById("startBtn").addEventListener("click", startScraping);
  document.getElementById("stopBtn").addEventListener("click", stopScraping);
  document.getElementById("clearBtn").addEventListener("click", clearData);
  document.getElementById("csvBtn").addEventListener("click", exportCSV);
  document.getElementById("xlsxBtn").addEventListener("click", exportXLSX);
  document.getElementById("jsonBtn").addEventListener("click", exportJSON);
}

// Inicializar grilla Handsontable
function initHandsontable() {
  try {
    const container = document.getElementById("hot");
    
    hot = new Handsontable(container, {
      data: scrapedData,
      columns: columnsDef,
      rowHeaders: true,
      colHeaders: columnsDef.map(col => col.title),
      wordWrap: false,
      manualColumnResize: true,
      columnSorting: true,
      licenseKey: "non-commercial-and-evaluation",
      // Configuración para que quepa bien en el layout oscuro
      width: "100%",
      height: "100%",
      modifyColWidth: function (w) {
        return w > 250 ? 250 : w;
      }
    });
    console.log("[Maps Scraper] Handsontable inicializado correctamente.");
  } catch (err) {
    console.error("[Maps Scraper] Error al inicializar Handsontable:", err);
  }
}

// Detectar si la pestaña actual es elegible y pingear, y recuperar el estado persistido
function detectActiveTabAndPing() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs || !tabs[0]) return;
    
    const tab = tabs[0];
    activeTabId = tab.id;
    activeTabUrl = tab.url || "";

    // Verificar si la URL coincide con Google
    if (!isGoogleUrl(tab.url)) {
      showWarning("Por favor abrí Google Maps o Google Search con resultados locales.");
      return;
    }

    // Pingear content script en todos los frames
    chrome.tabs.sendMessage(activeTabId, { action: "ping" }, { frameId: 0 }, (response) => {
      // Ignoramos errores de conexión inicial, pero intentamos contar items
      setTimeout(countItemsOnPage, 500);
    });

    // Recuperar datos y estado de scraping almacenados en el background script
    chrome.runtime.sendMessage({ action: "getScrapedState" }, (response) => {
      if (response) {
        scrapedData = response.scrapedData || [];
        updateScrapingState(response.isScraping);
        
        // Si hay datos previos, cargarlos en la grilla y habilitar descargas
        if (scrapedData.length > 0) {
          hot.loadData([...scrapedData]);
          hot.render();
          document.getElementById("scrapedCount").textContent = scrapedData.length;
          document.getElementById("csvBtn").disabled = false;
          document.getElementById("xlsxBtn").disabled = false;
          document.getElementById("jsonBtn").disabled = false;
        }
      }
    });
  });
}

function isGoogleUrl(url) {
  if (!url) return false;
  return url.includes("google.com") || url.includes("google.es") || url.includes("google.co");
}

function showWarning(msg) {
  const statusBadge = document.getElementById("statusBadge");
  statusBadge.textContent = "Error";
  statusBadge.style.background = "rgba(239, 68, 68, 0.15)";
  statusBadge.style.color = "#ef4444";
  
  console.warn(msg);
}

// Consultar cantidad de items detectados en el DOM
function countItemsOnPage() {
  if (!activeTabId) return;
  chrome.tabs.sendMessage(activeTabId, { action: "detectItems" }, (response) => {
    if (chrome.runtime.lastError) {
      console.log("Esperando inyección del content script...");
      return;
    }
    if (response && typeof response.count === "number") {
      document.getElementById("detectedCount").textContent = response.count;
    }
  });
}

// Iniciar Scraping
function startScraping() {
  if (!activeTabId) return;
  
  const delaySec = parseInt(document.getElementById("delayInput").value, 10) || 3;
  const delayMs = delaySec * 1000;

  chrome.tabs.sendMessage(activeTabId, { action: "startScraping", delay: delayMs }, (response) => {
    if (chrome.runtime.lastError) {
      showWarning("No se pudo iniciar. Recargá la página de Google Maps e intentalo de nuevo.");
      return;
    }

    if (response && response.status === "started") {
      updateScrapingState(true);
      // Sincronizar estado en background
      chrome.runtime.sendMessage({ action: "setScrapingState", isScraping: true });
      // Actualizar badge en background.js
      chrome.runtime.sendMessage({ action: "updateBadge", text: "ON", color: "#a855f7" });
    }
  });
}

// Detener Scraping
function stopScraping() {
  if (!activeTabId) return;
  
  chrome.tabs.sendMessage(activeTabId, { action: "stopScraping" }, (response) => {
    updateScrapingState(false);
    // Sincronizar estado en background
    chrome.runtime.sendMessage({ action: "setScrapingState", isScraping: false });
    chrome.runtime.sendMessage({ action: "updateBadge", text: "" });
  });
}

// Actualizar el estado visual de los botones y badge
function updateScrapingState(scraping) {
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const statusBadge = document.getElementById("statusBadge");

  if (scraping) {
    statusBadge.textContent = "Scraping...";
    statusBadge.className = "status-badge scraping";
    startBtn.disabled = true;
    stopBtn.disabled = false;
  } else {
    statusBadge.textContent = "Idle";
    statusBadge.className = "status-badge";
    startBtn.disabled = false;
    stopBtn.disabled = true;
  }
}

// Escuchar mensajes provenientes del Content Script y Background
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "itemScrapedBroadcast") {
    // El background ya persistió el dato en su array principal.
    scrapedData = scrapedData || [];
    const exists = scrapedData.some(item => item.mapsUrl === message.data.mapsUrl && item.name === message.data.name);
    if (!exists) {
      scrapedData.push(message.data);
    }
    
    // Limitar vista previa a 1000 registros por rendimiento
    if (scrapedData.length <= 1000) {
      hot.loadData([...scrapedData]);
      hot.render();
    }
    
    // Actualizar contadores
    document.getElementById("scrapedCount").textContent = message.totalCount;
    
    // Habilitar botones de exportación
    document.getElementById("csvBtn").disabled = false;
    document.getElementById("xlsxBtn").disabled = false;
    document.getElementById("jsonBtn").disabled = false;
    
    sendResponse({ status: "itemAppended" });
    return true;
  }

  // Actualización de estado web (llega cuando el background terminó de verificar la URL)
  if (message.action === "itemUpdatedBroadcast") {
    const { data, index } = message;
    
    // Actualizar la entrada en el array local si existe
    if (index >= 0 && index < scrapedData.length) {
      scrapedData[index] = data;
    } else {
      // Fallback por nombre/url si el índice no coincide
      const localIndex = scrapedData.findIndex(item => item.mapsUrl === data.mapsUrl && item.name === data.name);
      if (localIndex !== -1) {
        scrapedData[localIndex] = data;
      }
    }
    
    // Refrescar la grilla sin recargar toda la data
    if (hot && scrapedData.length <= 1000) {
      hot.loadData([...scrapedData]);
      hot.render();
    }
    return true;
  }

  if (message.action === "scrapingProgress") {
    // Sincronizar visualmente
    sendResponse({ status: "progressUpdated" });
    return true;
  }

  if (message.action === "scrapingFinished") {
    updateScrapingState(false);
    const badge = document.getElementById("statusBadge");
    badge.textContent = "Done";
    badge.className = "status-badge done";
    chrome.runtime.sendMessage({ action: "updateBadge", text: "DONE", color: "#10b981" });
    sendResponse({ status: "finishedHandled" });
    return true;
  }
});

// Limpiar datos recolectados
function clearData() {
  scrapedData = [];
  hot.loadData([...scrapedData]);
  hot.render();
  document.getElementById("scrapedCount").textContent = "0";
  document.getElementById("csvBtn").disabled = true;
  document.getElementById("xlsxBtn").disabled = true;
  document.getElementById("jsonBtn").disabled = true;
  
  const badge = document.getElementById("statusBadge");
  badge.textContent = "Idle";
  badge.className = "status-badge";
  
  // Limpiar el estado y datos del background script
  chrome.runtime.sendMessage({ action: "clearScrapedData" });
}

// Exportar como CSV usando PapaParse y solicitando ubicación al usuario
function exportCSV() {
  if (scrapedData.length === 0) return;

  const csv = Papa.unparse(scrapedData);
  const blob = new Blob([new Uint8Array([0xEF, 0xBB, 0xBF]), csv], { type: "text/csv;charset=utf-8;" }); // UTF-8 con BOM
  const url = URL.createObjectURL(blob);
  const filename = `google_maps_scrape_${Date.now()}.csv`;
  
  // Usar la API de descargas de Chrome con saveAs: true para solicitar ubicación
  chrome.downloads.download({
    url: url,
    filename: filename,
    saveAs: true
  }, () => {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

// Construir el payload del export JSON (esquema v1, consumible por agentes AI y el dashboard)
function buildExportPayload() {
  let source = "google.com/maps";
  try {
    if (activeTabUrl) source = new URL(activeTabUrl).href;
  } catch (e) { /* URL relativa inesperada: se usa el fallback */ }
  return {
    schemaVersion: 1,
    meta: {
      source: source,
      scrapedAt: new Date().toISOString(),
      count: scrapedData.length,
      generator: "maps-scraper " + chrome.runtime.getManifest().version
    },
    results: scrapedData
  };
}

// Exportar como JSON (esquema v1) solicitando ubicación al usuario
function exportJSON() {
  if (scrapedData.length === 0) return;

  const json = JSON.stringify(buildExportPayload(), null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const filename = `google_maps_scrape_${Date.now()}.json`;

  // Usar la API de descargas de Chrome con saveAs: true para solicitar ubicación
  chrome.downloads.download({
    url: url,
    filename: filename,
    saveAs: true
  }, () => {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

// Exportar como Excel (XLSX) usando SheetJS y solicitando ubicación al usuario
function exportXLSX() {
  if (scrapedData.length === 0) return;

  const ws = {};
  let maxCol = 0;
  let maxRow = 0;

  // 1. Escribir cabeceras directamente en español
  columnsDef.forEach((col, cIdx) => {
    const cellRef = XLSX.utils.encode_cell({ r: 0, c: cIdx });
    ws[cellRef] = { t: 's', v: col.title };
    if (cIdx > maxCol) maxCol = cIdx;
  });

  // 2. Escribir datos fila por fila
  scrapedData.forEach((rowObj, rIdx) => {
    const rowNum = rIdx + 1;
    columnsDef.forEach((col, cIdx) => {
      const cellRef = XLSX.utils.encode_cell({ r: rowNum, c: cIdx });
      const rawVal = rowObj[col.data];
      const val = (rawVal === undefined || rawVal === null) ? "" : rawVal;

      let t = 's';
      let v = String(val);
      if (typeof val === 'number') {
        t = 'n';
        v = val;
      } else if (typeof val === 'boolean') {
        t = 'b';
        v = val;
      }

      ws[cellRef] = { t: t, v: v };
      if (cIdx > maxCol) maxCol = cIdx;
    });
    if (rowNum > maxRow) maxRow = rowNum;
  });

  // 3. Definir rango de la hoja (!ref)
  const startRef = XLSX.utils.encode_cell({ r: 0, c: 0 });
  const endRef = XLSX.utils.encode_cell({ r: maxRow, c: maxCol });
  ws['!ref'] = `${startRef}:${endRef}`;

  // 4. Crear el libro de trabajo (Workbook) como objeto plano compatible con todas las versiones
  const wb = {
    SheetNames: ["Resultados Maps"],
    Sheets: {
      "Resultados Maps": ws
    }
  };

  // Generamos el binario
  const wbout = XLSX.write(wb, { bookType: "xlsx", type: "binary" });
  
  function s2ab(s) {
    const buf = new ArrayBuffer(s.length);
    const view = new Uint8Array(buf);
    for (let i = 0; i < s.length; i++) view[i] = s.charCodeAt(i) & 0xFF;
    return buf;
  }

  const blob = new Blob([s2ab(wbout)], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const filename = `google_maps_scrape_${Date.now()}.xlsx`;

  // Usar la API de descargas de Chrome con saveAs: true para solicitar ubicación
  chrome.downloads.download({
    url: url,
    filename: filename,
    saveAs: true
  }, () => {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
