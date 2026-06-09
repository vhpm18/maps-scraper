# Google Maps & Local Finder Scraper

Una extensión de Chrome (MV3) ligera y premium inspirada en Instant Data Scraper, diseñada específicamente para extraer datos estructurados de listas de Google Maps y resultados del "Local Finder" de Google Search (incluso si están dentro de un iframe).

## Características principales

- **Extracción completa**: Captura Nombre, Valoración (Rating), Total de Reseñas, Categoría, Dirección, Teléfono, Sitio Web, Plus Code y URL de Google Maps.
- **Soporte Iframe (Google Search)**: Capaz de inyectarse y extraer datos de listas cargadas dentro de frames en resultados orgánicos de Google (como con `iframe.rvN3ke`).
- **Autoresolución SPA**: Utiliza `MutationObserver` y esperas dinámicas para capturar datos en tiempo real al hacer clic en cada elemento.
- **Exportación flexible**: Descarga directa de datos en formato **CSV** (usando PapaParse) o **Excel/XLSX** (usando SheetJS).
- **Vista previa interactiva**: Grilla de datos integrada mediante Handsontable en el Popup.

## Estructura del Proyecto

```text
maps-scraper/
├── manifest.json         # Configuración de la extensión Chrome (MV3)
├── README.md             # Instrucciones de uso e instalación
├── src/
│   ├── background.js     # Service Worker mínimo de control
│   ├── selectors.js      # Centralización de selectores CSS (para fácil actualización)
│   ├── extractor.js      # Lógica pura de extracción del panel lateral
│   ├── content.js        # Lógica de automatización (scrolling, clicking, observers)
│   └── popup/
│       ├── popup.html    # Interfaz del Popup
│       ├── popup.js      # Controlador de UI y exportación
│       └── popup.css     # Estilos modernos y premium (Glassmorphism & Dark Mode)
└── lib/                  # Librerías de terceros (Handsontable, PapaParse, SheetJS)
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
2. Abrí el popup de la extensión haciendo clic en su ícono.
3. El panel de la extensión detectará los elementos de la lista en la página.
4. Ajustá el tiempo de espera (delay) entre elementos (por defecto de 2 a 5 segundos, recomendado para evitar bloqueos).
5. Hacé clic en **Start Scraping**.
6. Observá cómo la extensión navega automáticamente haciendo clic en cada elemento de la lista y capturando su información detallada.
7. Al finalizar, o si hacés clic en **Stop**, elegí descargar los datos como **CSV** o **XLSX**.

## Ética de Scraping y Responsabilidad

Esta herramienta fue creada con fines académicos y de investigación. Se aconseja utilizar intervalos de retraso (delays) razonables para no sobrecargar los servidores y respetar los Términos de Servicio de Google.
