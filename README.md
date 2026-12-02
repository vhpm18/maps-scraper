# Google Maps & Local Finder Scraper

Extensión de Chrome (Manifest V3) para extraer datos estructurados de listas de **Google Maps** y de resultados del **"Local Finder"** de Google Search (incluso si están dentro de un iframe), con exportación a **CSV** y **Excel/XLSX**.

## Características principales

- **Extracción de hasta 38 columnas**: incluye datos del local, teléfonos adicionales, emails públicos y perfiles sociales encontrados en su sitio; también permite añadir una revisión manual de Chamber of Commerce con su URL, fecha de consulta, los datos publicados en la ficha (dirección, horarios, valoración, reseñas, servicios, categorías, medios de pago y empleados), la ruta del directorio publicada en el JSON-LD, el texto del encabezado del perfil y de su bloque de detalle, los establecimientos parecidos que muestra el directorio y las 15 reseñas más recientes con su autor, fecha, valoración y respuesta del negocio.
- **Dos modos de búsqueda**: rastrear la lista de Google que ya está abierta o crear un lote que combina consultas/categorías con ubicaciones personalizadas en una pestaña aparte.
- **Selector de categorías**: busca y selecciona entre 4.274 categorías del catálogo proporcionado; la vista por grupos organiza las categorías mediante palabras clave para facilitar la exploración.
- **Ubicaciones postales**: explora ciudades, regiones y códigos postales de 100 países, añade varias ubicaciones y combínalas con ubicaciones propias.
- **Control previo del recorrido**: frase exacta opcional, máximo de resultados por búsqueda o sin límite, y pausa configurable entre locales.
- **Enriquecimiento seleccionable**: activar resultados web de Google, verificar el estado del sitio y buscar contactos publicados en la web del negocio.
- **Verificación de estado del sitio web**: clasifica la respuesta como Activa, Bloqueada (403), Bloqueada (Cloudflare/WAF), Parking (GoDaddy/Venta), Timeout (Inactiva) o Inactiva / Caída.
- **Contactos públicos, no estimados**: recopila emails, enlaces sociales y teléfonos `tel:` del sitio y de una página de contacto reconocida. No infiere razón social ni datos de empleados.
- **Resultados web orgánicos**: captura hasta los 5 primeros resultados del iframe de búsquedas web (`iframe.rvN3ke`) que Google muestra en el panel de detalles.
- **Soporte iframe (Google Search)**: se inyecta y extrae datos de listas cargadas dentro de frames en resultados orgánicos de Google (Local Finder).
- **Automatización del feed**: recorre la lista haciendo clic en cada card con eventos sintéticos (compatibles con `jsaction` de Google, sin navegar fuera de la SPA), espera a que el panel de detalles cambie de local, scrollea el panel para forzar la carga del iframe y avanza al siguiente elemento.
- **Fin de lista detectado**: si tras 3 scrolls consecutivos no aparecen elementos nuevos, el scraping termina solo.
- **Deduplicación**: por URL de la card (o nombre + índice como fallback) durante el recorrido y por URL + nombre al guardar resultados.
- **Delay configurable**: deslizador de 2 a 10 segundos entre elementos (por defecto 3 s), recomendado para evitar bloqueos.
- **Exportación flexible**: CSV con BOM UTF-8 (PapaParse), **JSON esquema v2** (ideal para agentes AI, con id estable por perfil e índice editable) o XLSX (SheetJS, hoja "Resultados Maps"). Archivo `google_maps_scrape_<timestamp>.csv|.json|.xlsx` con diálogo de guardado.
- **Vista previa interactiva**: grilla Handsontable en el popup (ordenable, columnas redimensionables), limitada a 1000 filas; la exportación incluye todos los datos.

## Estructura del Proyecto

```text
maps-scraper/
├── manifest.json         # Configuración de la extensión Chrome (MV3)
├── README.md             # Instrucciones de uso e instalación
├── src/
│   ├── background.js     # Service Worker: lote de búsquedas, contactos públicos y estado web
│   ├── data/
│   │   ├── categories.json       # Categorías del catálogo proporcionado
│   │   ├── countries.json        # Países con datos postales
│   │   └── locations/            # Índices postales comprimidos por país
│   ├── selectors.js      # Centralización de selectores CSS y del contenedor de detalles
│   ├── extractor.js      # Lógica pura de extracción del panel lateral e iframe de resultados
│   ├── content.js        # Automatización: bucle de scraping, scrolls, clics y esperas
│   └── popup/
│       ├── popup.html    # Interfaz del Popup
│       ├── popup.js      # Controlador de UI, vista previa y exportación
│       ├── popup.css     # Estilos del popup en tema oscuro
│       ├── chamber-review.html # Formulario de revisión manual de Chamber
│       ├── chamber-review.js   # Búsqueda asistida y guardado de datos confirmados
│       └── chamber-review.css  # Estilos de la página de revisión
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
2. Abre el popup y elige **Usar resultados abiertos** para recorrer la lista actual, o **Crear búsquedas por lote** para generar consultas nuevas sin reemplazar tu pestaña.
3. En modo lote, elige **Consulta directa** para escribir términos o **Categorías** para buscar en el catálogo, seleccionar categorías o activar grupos. Los grupos se asignan por palabras clave porque el catálogo original no incluye jerarquías.
4. Elige un país para buscar por ciudad, región o código postal. Selecciona una o varias ubicaciones; también puedes activar **Usar ubicaciones personalizadas** y escribirlas, una por línea. Se ejecuta una búsqueda por cada combinación de término y ubicación. La opción de frase exacta pone el término entre comillas; Google sigue decidiendo la relevancia.
5. Elige el **máximo por búsqueda** (1–5000, predeterminado 500) o activa **Sin límite**. Configura la pausa de 2–10 segundos entre locales.
6. Selecciona qué recopilar: resultados web de Google, verificación del sitio y/o contactos que el negocio publica en su web. La búsqueda de contactos puede leer la portada y una página de contacto, si se encuentra.
7. Haz clic en **Iniciar**. En modo lote se abre una pestaña dedicada y las consultas se procesan en secuencia; la pestaña original queda intacta. **Detener** cancela la consulta actual y las siguientes.
8. Revisa los datos en la vista previa (virtualizada, ordenable y con columnas redimensionables) y usa **Limpiar todo** para vaciar la sesión.
9. Para contrastar un negocio, selecciona su fila y pulsa **🏛 Chamber**. Pulsa **Buscar en Chamber**: la extensión consulta el buscador del directorio con el nombre y el estado del negocio, y lista las coincidencias ordenadas por similitud. Cada coincidencia abre la ficha `https://www.chamberofcommerce.com/<slug>` en otra pestaña; **Usar esta URL** la carga en el formulario y captura la ficha publicada. Si la consulta directa falla, la extensión abre el buscador en una pestaña de fondo y lee la respuesta. Cuando Chamber pide una verificación, aparece **Abrir búsqueda de Chamber manualmente**: abre los resultados en una pestaña visible, espera a que completes la verificación y captura la respuesta desde esa misma pestaña, así la lista se completa sola. Con la URL cargada, **Capturar ficha del perfil** lee la página del perfil (reutiliza la pestaña si ya está abierta), completa categoría, teléfono, email, web y descripción solo cuando están vacíos, y muestra dirección, horarios, valoración, reseñas, empleados, servicios, categorías, medios de pago, el texto del encabezado del perfil (`main > div.bg-light.p-0.p-md-4 > section`) y el de su bloque de detalle (`section > div > div:nth-child(2)`, sin repetir el listado de parecidos), y los establecimientos parecidos de ese bloque (`... > div:nth-child(2) > div`) con nombre, enlace, dirección, teléfono, valoración y cantidad de reseñas; si un dato ya cargado difiere, aparece como conflicto con un botón **Usar** para no reemplazarlo en silencio. Confirma manualmente la coincidencia y guarda solo los datos publicados. El estado, la URL del perfil, la fecha y los datos de la ficha se conservan junto a los campos de Chamber, separados de los datos originales de Google.
10. Con el perfil cargado, **Capturar 15 reseñas** entra en `#ReviewSection`, pulsa una sola vez **Load More Reviews** (el propio enlace pide 15) y guarda esa tanda con autor, fecha, valoración, texto y respuesta del negocio cuando existe. Las reseñas se muestran en la página de revisión, se copian como texto plano con **Copiar reseñas** y se guardan junto con la revisión.
11. Exporta CSV, JSON o Excel. Los contactos públicos aparecen en las columnas `Emails públicos`, `Teléfonos adicionales` y `Redes sociales`; los campos de Chamber aparecen como columnas independientes, incluidos dirección, horarios, valoración, reseñas, servicios, categorías, medios de pago, cantidad de empleados, texto del encabezado, detalle del encabezado, resumen de establecimientos parecidos, cantidad de reseñas capturadas y fecha de la última reseña. El JSON incluye además la lista completa de las reseñas y la de los establecimientos parecidos.

## Cargar un export y filtrar prospectos desde el popup

La vista previa ya no depende de una sesión de scraping viva: **📂 Cargar JSON** lee un `google_maps_scrape_*.json` (o cualquier array de locales) y reemplaza los resultados de la sesión. El archivo se valida y se sanea en el background (solo valores planos, sin `__proto__`/`constructor`, texto y arrays acotados) antes de guardarse. Si ya había locales cargados, el popup pide confirmación porque los reemplaza.

Debajo del título queda una nota con el resultado real de la carga: `Cargados 107 locales · 24 sin web · 24 prospectos`. Los tres números son la verdad completa —cuántos entraron, cuántos no tienen sitio y cuántos quedaron marcados—, así que si el marcado no coincide con los sin web el motivo aparece escrito ahí mismo (`respetados por baja manual`), en vez de dejar un contador que no cierra.

Al cargar un archivo, el popup aplica las mismas reglas que el dashboard —una sola fuente, `dashboard/dashboard-core.js`: adopta el índice `profiles` del archivo, después las marcas `prospect: true` de cada fila, y marca los locales sin sitio web. **◆ Marcar prospecto** actúa sobre la fila seleccionada y **Solo prospectos N** filtra la grilla, con la fila marcada en ámbar. El estado por perfil vive en el `localStorage` de la extensión (`mapsScraper.profiles`), indexado por un id estable (el place id del token `!19s` de la URL de Maps, si no el `ftid` `0x…:0x…`, si no el `cid`, y como último recurso nombre + dirección); cada entrada guarda la marca, la baja manual (`skippedAt`) y el puntero de Chamber (estado, URL del perfil y fecha de revisión). Ese índice viaja en el JSON exportado y es lo que hace que la marca puesta acá la adopte el dashboard al cargar el archivo, y al revés.

**Las marcas no cruzan solas entre el dashboard y el popup.** El dashboard corre en `http://127.0.0.1:8000` y el popup en `chrome-extension://…`: son dos orígenes distintos, cada uno con su propio `localStorage`, y ninguno puede leer el del otro. El archivo es el canal. **Descargar JSON** en el dashboard exporta el documento v2 completo —resultados con `id` y marca, más el índice `profiles`— y el popup lo adopta al cargar ese archivo; el export del popup hace lo mismo en sentido contrario. Por eso los dos conteos pueden diferir sin que haya un bug: cada uno lista lo que sabe. La nota de carga informa `N sin web` y `M prospectos` sobre el total marcado, así el número del badge y el de la nota siempre coinciden.

## Fuentes de datos geográficos

Los índices postales por país se derivan de [outscraper/postal-codes-json-xml-csv](https://github.com/outscraper/postal-codes-json-xml-csv), que distribuye datos de [GeoNames](https://www.geonames.org/). Se incluyen solo código postal, localidad y región, en archivos gzip separados por país que la extensión descomprime al seleccionar un país. La fuente indica una actualización del 18 de junio de 2024.

El conjunto está publicado bajo [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Esta integración transforma y comprime los registros para su búsqueda local; se atribuyen los datos a GeoNames y la conversión a Outscraper. El catálogo de categorías se genera a partir del archivo proporcionado en `categories/categories.txt`.

## Export JSON y dashboard "Agent Inbox"

Además de CSV/XLSX, el popup exporta **JSON con esquema versionado** (`schemaVersion: 2`):

- `meta`: fuente, fecha, cantidad y generador.
- `profiles`: índice por perfil, indexado por `id` estable. Es el documento editable: cada entrada lleva `name`, `address`, `prospect`, `skippedAt` y el puntero de Chamber (`chamber: { status, profileUrl, checkedAt }`).
- `results`: los registros del scrape, cada uno con su `id` y su `prospect` ya resueltos desde el índice, para que el archivo se lea igual desde la extensión, el dashboard o un agente.

Se puede editar `profiles` a mano: `prospect: true` marca, `skippedAt` da de baja y `prospect: false` sin baja significa "sin opinión" (no borra una marca local; en ese caso manda el `prospect` de la fila). Al cargar un archivo v2 se adopta el índice; al cargar un v1 (o un array plano) se migran los stores viejos `mapsScraper.prospects` / `mapsScraper.prospectSkips` al índice nuevo (solo se descartan las claves que efectivamente se consumieron: las de locales que no vinieron en ese archivo quedan para el próximo, y una clave vieja nunca pisa una decisión ya tomada en el índice). Cuatro precedencias que conviene tener claras: el índice del archivo manda sobre el `prospect` heredado en `results`; una baja (`skippedAt`) manda sobre una marca; una entrada con `opinionAt` anterior a la opinión local no la revive (cargar un export viejo no deshace un desmarque hecho después, y la carga avisa cuántos perfiles siguen de baja); y el puntero de Chamber nunca retrocede (gana el `checkedAt` más nuevo y legible, así que cargar un export anterior no borra una revisión posterior). `opinionAt` es la fecha de la marca o de la baja — distinta de `updatedAt`, que cambia con cualquier escritura del perfil, como aprender el puntero de Chamber. Para forzar desde el JSON un cambio sobre una opinión local más nueva, poné un `opinionAt` posterior (o quitá las fechas de esa entrada): sin fechas, el archivo manda y la carga es idempotente. Revivir una baja desde el botón "marcar sin web" también sella `opinionAt`, así que un archivo viejo no la deshace. Los nuevos campos de contacto siguen siendo opcionales y conservan compatibilidad con exports anteriores.

El dashboard vive en `dashboard/` (HTML/CSS/JS vanilla, sin build, sin CDN):

1. Servilo con `python3 dashboard/serve.py` (desde la raíz del repo) y abrí `http://127.0.0.1:8000/dashboard/`. El script manda `Cache-Control: no-store` a propósito: con `python3 -m http.server` no hay cabeceras de caché, Chrome cachea cada `.js` por separado y puede servir un `dashboard-core.js` viejo junto a un `dashboard.js` nuevo (el síntoma es un `ReferenceError` sobre una función que sí está en el archivo). Si ya tenías la página abierta, hacé una recarga dura (`Ctrl+Shift+R`) una vez.
2. Cargá el export con **Cargar JSON** o arrastrando el `google_maps_scrape_*.json` a la ventana (arranca con datos demo).
3. La bandeja califica cada local con una heurística explicable (rating + reseñas + teléfono + salud del sitio, máx. 92): 🔥 calientes, ⚠ con señal (sitio caído/bloqueado/parking), fríos.
4. Cada local muestra su detalle con el **"por qué" del score** y su **JSON copiable** para pegarlo directo en un agente AI; **Copiar todos** copia el array filtrado. **Buscar en Chamber** abre la página de resultados del directorio con el nombre y la ubicación del negocio: cada coincidencia es un perfil clicable, sin pasar por el JSON. Dentro de *Avanzado* queda el flujo por `slug`: abrir la respuesta JSON, pegarla y listar los perfiles como `https://www.chamberofcommerce.com/<slug>`. La búsqueda y selección son manuales y no intentan superar verificaciones del sitio. El botón **Abrir ficha ↗** abre la ficha completa en una pestaña nueva (`local.html`): señales del sitio y SEO (red social como web, HTTPS, salud), herramientas (PageSpeed, indexación site:), propuestas de automatización heurísticas, checklist on-page y prompt copiable para el agente. Cuando el export trae datos de Chamber, el panel y la ficha muestran el **perfil capturado**: estado, categoría, descripción, contacto, horarios, valoración, servicios, pagos, empleados, ruta del directorio, encabezado y su detalle, establecimientos parecidos y las reseñas guardadas.
5. **◆ Marcar prospecto** (en el panel y en la ficha) guarda el local como prospecto en el navegador; el chip **◆ Prospectos** filtra la bandeja y la tabla, y la marca viaja como `prospect: true` en el JSON copiado y en el índice `profiles` del documento exportado. Al cargar un export, los locales sin sitio web se marcan como prospectos automáticamente (el demo no, para no sembrar el store con datos ficticios), y **una baja manual se respeta**: queda como `skippedAt` en `mapsScraper.profiles` y el marcado automático no la revierte. El botón **◆ Marcar sin web · N** es la acción explícita: marca a mano los que faltan y, si apretás, también revierte las bajas (N = los que faltan; se deshabilita cuando no queda ninguno). La identidad se resuelve por el place id de la URL de Maps, si no por el `ftid`, si no por el `cid`, y como último recurso por nombre + dirección, así que sobrevive a recargas y a distintos exports. **Descargar JSON** baja siempre el documento v2 completo —nunca la vista filtrada— con el `id` y la marca de cada local más el índice `profiles`: ese archivo es lo que lleva marcas y revisiones de Chamber a la extensión, porque cada origen tiene su propio `localStorage`. El índice incluye el puntero de Chamber (estado, URL y fecha), así que un perfil revisado se ve marcado en la extensión y en el dashboard aunque la ficha completa no esté en el lote.
6. El botón **Vista tabla** muestra la misma data en tabla compacta, con la columna de estado de Chamber.
7. Acepta tanto el export JSON como los CSV viejos del scraper (mapeo de encabezados en español, incluidas las columnas de Chamber).

## Dominios soportados

El content script se inyecta en `/maps/*` y `/search*` de: google.com, google.es, google.com.ar, google.com.mx, google.cl, google.com.co, google.co.ve, google.com.pe y google.com.uy (ver `manifest.json`).

## Arquitectura técnica (resumen)

- El **popup** configura el origen, el plan de consultas, el límite y los enriquecimientos. El lote se ejecuta en una pestaña dedicada y el service worker avanza entre búsquedas.
- El **content script** (`content.js`) ejecuta el bucle: clic sintético sobre la card (`mousedown`/`mouseup`/`click` con coordenadas, no `anchor.click()`, para no perder la SPA), espera activa (polling) a que el `h1` del panel cambie al nuevo local, scroll multi-vector del panel (`scrollTop` + `WheelEvent` + `KeyboardEvent` PageDown) y espera del iframe `rvN3ke`.
- El **extractor** (`extractor.js`) normaliza rating (coma→punto), reseñas (solo dígitos), resuelve redirecciones `google.com/url?q=`, y lee el iframe probando tarjetas `.qbsh5d`, selectores estándar y dos fallbacks por enlaces.
- El **service worker** (`background.js`) mantiene los resultados y el estado del lote en `chrome.storage.session`, actualiza el badge, verifica los sitios seleccionados, busca contactos públicos en la portada y una página de contacto cuando está disponible, y guarda las revisiones manuales de Chamber.

## Limitaciones y notas técnicas

- **Datos de sesión**: los resultados se conservan en `chrome.storage.session` aunque Chrome reinicie el service worker; se eliminan al terminar la sesión del navegador o al limpiar los resultados. Exportá los datos que quieras conservar.
- **Contactos incompletos**: solo se devuelven datos visibles en HTML público y enlaces telefónicos/sociales del sitio; una página dinámica, un bloqueo o una dirección no publicada pueden dejar esos campos vacíos. No hay proveedor de enriquecimiento pago conectado ni se inventan razón social o empleados.
- **Iframes localizados o cross-origin**: si el iframe `rvN3ke` carga un dominio distinto o una variante localizada, la columna *Resultados Web* puede venir vacía.
- **Selectores CSS frágiles**: Google cambia su DOM con frecuencia. Todos los selectores están centralizados en `src/selectors.js` y los fallbacks en `extractor.js`/`content.js` para actualizarlos en un solo lugar.
- **Detección de dominio en el popup**: el aviso de "no estás en Google" cubre google.com/.es/.co; en otros TLDs puede advertir en consola aunque estés en un dominio soportado.
- Requiere Chrome con soporte de Manifest V3 y carga en modo desarrollador (no hay versión publicada en la Web Store).

## Librerías incluidas (vendidas en `lib/`)

- PapaParse (CSV), SheetJS/XLSX (Excel), Handsontable (grilla de vista previa), jQuery y Bootstrap CSS. Versiones exactas según banner donde esté disponible; ver comentarios iniciales de cada archivo.

## Ética de Scraping y Responsabilidad

Esta herramienta fue creada con fines académicos y de investigación. Se aconseja utilizar intervalos de retraso (delays) razonables para no sobrecargar los servidores y respetar los Términos de Servicio de Google.
