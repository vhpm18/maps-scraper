# Google Maps & Local Finder Scraper

Extensión de Chrome (Manifest V3) para extraer datos estructurados de listas de **Google Maps** y de resultados del **"Local Finder"** de Google Search (incluso si están dentro de un iframe), con exportación a **CSV** y **Excel/XLSX**.

## Características principales

- **Extracción de 13 columnas**: Nombre, Valoración, Reseñas, Categoría, Dirección, Sitio Web, Estado Web, Teléfono, Plus Code, Horarios, Resultados Web, URL de Maps y Fecha de Captura.
- **Verificación de estado del sitio web**: por cada local extraído, el service worker consulta su sitio y clasifica el resultado en la columna *Estado Web*: Activa, Bloqueada (403), Bloqueada (Cloudflare/WAF), Parking (GoDaddy/Venta), Timeout (Inactiva) o Inactiva / Caída.
- **Resultados web orgánicos**: captura hasta los 5 primeros resultados del iframe de búsquedas web (`iframe.rvN3ke`) que Google muestra en el panel de detalles.
- **Soporte iframe (Google Search)**: se inyecta y extrae datos de listas cargadas dentro de frames en resultados orgánicos de Google (Local Finder).
- **Automatización del feed**: recorre la lista haciendo clic en cada card con eventos sintéticos (compatibles con `jsaction` de Google, sin navegar fuera de la SPA), espera a que el panel de detalles cambie de local, scrollea el panel para forzar la carga del iframe y avanza al siguiente elemento.
- **Fin de lista detectado**: si tras 3 scrolls consecutivos no aparecen elementos nuevos, el scraping termina solo.
- **Deduplicación**: por URL de la card (o nombre + índice como fallback) durante el recorrido, y por URL + nombre en la vista previa del popup.
- **Delay configurable**: deslizador de 2 a 10 segundos entre elementos (por defecto 3 s), recomendado para evitar bloqueos.
- **Exportación flexible**: CSV con BOM UTF-8 (PapaParse), **JSON esquema v1** (ideal para agentes AI) o XLSX (SheetJS, hoja "Resultados Maps"). Archivo `google_maps_scrape_<timestamp>.csv|.json|.xlsx` con diálogo de guardado.
- **Vista previa interactiva**: grilla Handsontable en el popup (ordenable, columnas redimensionables), limitada a 1000 filas; la exportación incluye todos los datos.

## Estructura del Proyecto

```text
maps-scraper/
├── manifest.json         # Configuración de la extensión Chrome (MV3)
├── README.md             # Instrucciones de uso e instalación
├── src/
│   ├── background.js     # Service Worker: recepción de items, badge y chequeo de estado web
│   ├── selectors.js      # Centralización de selectores CSS y del contenedor de detalles
│   ├── extractor.js      # Lógica pura de extracción del panel lateral e iframe de resultados
│   ├── content.js        # Automatización: bucle de scraping, scrolls, clics y esperas
│   └── popup/
│       ├── popup.html    # Interfaz del Popup
│       ├── popup.js      # Controlador de UI, vista previa y exportación
│       └── popup.css     # Estilos (glassmorphism y dark mode)
└── lib/                  # Librerías vendidas (Handsontable, PapaParse, SheetJS, jQuery, Bootstrap)
```

## Instrucciones de Instalación

1. Descargá o ubicá la carpeta `maps-scraper` en tu sistema.
2. Abrí Google Chrome y navegá a `chrome://extensions/`.
3. Activá el **Modo de desarrollador** (esquina superior derecha).
4. Hacé clic en **Cargar descomprimida** (esquina superior izquierda).
5. Seleccioná la carpeta `maps-scraper`.
6. ¡Listo! Fijá el ícono de la extensión en tu barra de herramientas.

## Cómo usar

1. Buscá algún comercio o servicio en Google Maps (ej. "Spa in Boston") o hacé clic en "Ver todo" en una búsqueda de negocios de Google.
2. Abrí el popup de la extensión haciendo clic en su ícono. Verá los contadores de *Items Detectados* e *Items Extraídos*.
3. Ajustá el **delay** entre elementos (2–10 s, por defecto 3 s; delays altos reducen el riesgo de bloqueo).
4. Hacé clic en **Iniciar**. La extensión recorre la lista automáticamente: clica cada card, espera que el panel muestre el local nuevo, scrollea el panel y captura sus datos (incluidos los resultados web del iframe y el estado del sitio).
5. Podés detener en cualquier momento con **Detener**. Al terminar (o al detener), el estado pasa a *Done*.
6. Revisá los datos en la grilla de vista previa (hasta 1000 filas; ordená y redimensioná columnas) y usá **Limpiar todo** si querés empezar de nuevo.
7. Exportá con **Exportar CSV** o **Exportar Excel**; el navegador te pedirá dónde guardar el archivo.

## Export JSON y dashboard "Agent Inbox"

Además de CSV/XLSX, el popup exporta **JSON con esquema versionado** (`schemaVersion: 1`): `meta` (fuente, fecha, cantidad, generador) + `results` con los 13 campos por local. Este formato es el que consumen agentes AI y el dashboard incluido.

El dashboard vive en `dashboard/` (HTML/CSS/JS vanilla, sin build, sin CDN):

1. Servilo con cualquier servidor estático, ej.: `python3 -m http.server 4173` dentro de `dashboard/`, y abrí `http://127.0.0.1:4173`.
2. Cargá el export con **Cargar JSON** o arrastrando el `google_maps_scrape_*.json` a la ventana (arranca con datos demo).
3. La bandeja califica cada local con una heurística explicable (rating + reseñas + teléfono + salud del sitio, máx. 92): 🔥 calientes, ⚠ con señal (sitio caído/bloqueado/parking), fríos.
4. Cada local muestra su detalle con el **"por qué" del score** y su **JSON copiable** para pegarlo directo en un agente AI; **Copiar todos** copia el array filtrado. El botón **Abrir ficha ↗** abre la ficha completa en una pestaña nueva (`local.html`): señales del sitio y SEO (red social como web, HTTPS, salud), herramientas (PageSpeed, indexación site:), propuestas de automatización heurísticas, checklist on-page y prompt copiable para el agente.
5. El botón **Vista tabla** muestra la misma data en tabla compacta.
6. Acepta tanto el export JSON como los CSV viejos del scraper (mapeo de encabezados en español).

## Dominios soportados

El content script se inyecta en `/maps/*` y `/search*` de: google.com, google.es, google.com.ar, google.com.mx, google.cl, google.com.co, google.co.ve, google.com.pe y google.com.uy (ver `manifest.json`).

## Arquitectura técnica (resumen)

- El **popup** orquesta: envía `startScraping`/`stopScraping` al content script y recibe `itemScraped`/`scrapingProgress`/`scrapingFinished`.
- El **content script** (`content.js`) ejecuta el bucle: clic sintético sobre la card (`mousedown`/`mouseup`/`click` con coordenadas, no `anchor.click()`, para no perder la SPA), espera activa (polling) a que el `h1` del panel cambie al nuevo local, scroll multi-vector del panel (`scrollTop` + `WheelEvent` + `KeyboardEvent` PageDown) y espera del iframe `rvN3ke`.
- El **extractor** (`extractor.js`) normaliza rating (coma→punto), reseñas (solo dígitos), resuelve redirecciones `google.com/url?q=`, y lee el iframe probando tarjetas `.qbsh5d`, selectores estándar y dos fallbacks por enlaces.
- El **service worker** (`background.js`) mantiene los datos en memoria, actualiza el badge y verifica el estado del sitio de cada local (fetch con timeout de 7 s y UA de Chrome desktop).

## Limitaciones y notas técnicas

- **Estado en RAM**: los datos extraídos viven en la memoria del service worker; si Chrome lo reinicia (MV3 lo hace periódicamente), los datos no exportados se pierden. Exportá pronto.
- **Iframes localizados o cross-origin**: si el iframe `rvN3ke` carga un dominio distinto o una variante localizada, la columna *Resultados Web* puede venir vacía.
- **Selectores CSS frágiles**: Google cambia su DOM con frecuencia. Todos los selectores están centralizados en `src/selectors.js` y los fallbacks en `extractor.js`/`content.js` para actualizarlos en un solo lugar.
- **Detección de dominio en el popup**: el aviso de "no estás en Google" cubre google.com/.es/.co; en otros TLDs puede advertir en consola aunque estés en un dominio soportado.
- Requiere Chrome con soporte de Manifest V3 y carga en modo desarrollador (no hay versión publicada en la Web Store).

## Librerías incluidas (vendidas en `lib/`)

- PapaParse (CSV), SheetJS/XLSX (Excel), Handsontable (grilla de vista previa), jQuery y Bootstrap CSS. Versiones exactas según banner donde esté disponible; ver comentarios iniciales de cada archivo.

## Ética de Scraping y Responsabilidad

Esta herramienta fue creada con fines académicos y de investigación. Se aconseja utilizar intervalos de retraso (delays) razonables para no sobrecargar los servidores y respetar los Términos de Servicio de Google.
