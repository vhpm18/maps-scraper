# Google Maps & Local Finder Scraper

Extensión de Chrome (Manifest V3) que extrae datos estructurados de listas de **Google Maps** y del **Local Finder** de Google Search (incluidos los resultados que viven dentro de iframes), y los exporta a **CSV**, **JSON** y **Excel**. Trae además un **dashboard local opcional** para calificar los locales, marcarlos como prospectos y revisar su ficha de Chamber of Commerce.

Todo corre en tu máquina: no hay build, no hay backend y no hay dependencias remotas. Lo que ves en el repo es lo que carga Chrome.

## Requisitos

| Requisito | Para qué | Versión mínima |
| --- | --- | --- |
| Google Chrome o Chromium | Correr la extensión y abrir el dashboard | 88 |
| Python 3 | Servir el dashboard sin caché | 3.8 |
| Git | Clonar el repositorio | cualquiera reciente |

No hace falta Node, `npm install`, bundler ni base de datos. Las librerías del cliente ya vienen vendorizadas en `lib/`.

> `DecompressionStream` (necesario para descomprimir los índices postales en el popup) existe desde Chrome 80. Manifest V3 ya exige 88, así que un solo requisito cubre los dos casos.

## Arranque rápido

### 1. Clonar

```bash
git clone https://github.com/vhpm18/maps-scraper.git
cd maps-scraper
```

### 2. Cargar la extensión

1. Abrí `chrome://extensions/`.
2. Activá **Modo de desarrollador** (arriba a la derecha).
3. **Cargar descomprimida** y elegí la carpeta del repo (la que tiene `manifest.json`).
4. Fijá el ícono de la extensión en la barra de herramientas.

No hay paso de compilación: `manifest.json` y `src/` son exactamente lo que corre Chrome. Después de editar cualquier archivo de la extensión hay que recargarla (ver [Desarrollo](#desarrollo)).

### 3. Levantar el dashboard

```bash
python3 dashboard/serve.py
```

Abrí <http://127.0.0.1:8000/dashboard/>. La bandeja arranca con datos demo embebidos (16 locales) para que puedas ver la interfaz antes de tener un export.

Opciones:

```bash
python3 dashboard/serve.py --port 8081 --bind 127.0.0.1
```

### 4. Verificar que quedó bien

- `chrome://extensions` muestra la extensión sin errores y el popup abre.
- El dashboard carga el demo y muestra la bandeja agrupada por calientes / con señal / fríos.
- El botón **Abrir ficha ↗** de una tarjeta abre `dashboard/local.html`.
- **Cargar JSON** acepta `dashboard/ejemplo-export.json` (export de muestra con `schemaVersion: 2`).

### 5. Primer dato real

Abrí <https://www.google.com/maps>, buscá un rubro (por ejemplo "spa in Boston") y dejá la lista de resultados visible. Abrí el popup y elegí **Usar resultados abiertos**. Cuando termine, revisá la vista previa y exportá **JSON**. En el dashboard, cargá ese archivo con **Cargar JSON** o arrastrándolo a la ventana.

## Mapa del repositorio

```text
maps-scraper/
├── manifest.json               # MV3: permisos, dominios inyectados, popup
├── src/
│   ├── background.js           # Service worker: lote, badge, contactos públicos, estado web, storage
│   ├── selectors.js            # Todos los selectores CSS de Google, en un solo lugar
│   ├── extractor.js            # Extracción pura del panel de detalles y del iframe de resultados
│   ├── content.js              # Bucle de scraping: clics sintéticos, scrolls, esperas
│   ├── data/
│   │   ├── categories.json     # 4.274 categorías con su frecuencia (ver categories/)
│   │   ├── countries.json      # 100 países con índice postal disponible
│   │   └── locations/*.json.gz # Índice postal por país: [código, localidad, región]
│   └── popup/
│       ├── popup.html|js|css   # Interfaz principal: configuración, vista previa, import/export
│       ├── chamber-review.html|js|css  # Formulario de revisión manual de Chamber
├── dashboard/                  # Dashboard local (HTML/CSS/JS vanilla, sin build, sin CDN)
│   ├── dashboard-core.js       # NÚCLEO COMPARTIDO: normaliza, califica, resuelve id, arma el export v2
│   ├── dashboard.js|css|html   # Bandeja "Agent Inbox"
│   ├── local.js|css|html       # Ficha detallada de un local
│   ├── ejemplo-export.json     # Export de muestra (v2) para probar la carga
│   └── serve.py                # Servidor estático con Cache-Control: no-store
├── lib/                        # Librerías vendorizadas: Handsontable, PapaParse, SheetJS, Bootstrap
├── icons/                      # Íconos de la extensión (16/32/64/128)
├── categories/categories.txt   # Fuente del catálogo de categorías (Excel renombrado a .txt)
├── design/                     # Mockups HTML de referencia; no se usan en runtime
├── odd/tasks/                  # Notas de trabajo del desarrollo; no se usan en runtime
└── .gitignore                  # data/, *.csv, *.xlsx y notas personales quedan fuera del repo
```

Dos cosas que confunden en la primera lectura:

- **`dashboard/dashboard-core.js` no pertenece solo al dashboard.** Lo cargan también `popup.html` y `chamber-review.html`. Es la única fuente para normalizar registros, resolver el `id` estable y construir el documento de export. Si cambiás una regla ahí, cambia en los dos lados a la vez.
- **`data/` no existe en el repo.** Es la carpeta donde caen tus exports locales; está ignorada junto con `*.csv` y `*.xlsx`.

## Cómo funciona el flujo

```text
Google Maps / Local Finder
        │  content.js: clic sintético en cada card + scroll
        ▼
   extractor.js ──► background.js ──► chrome.storage.session
                                            │
                                  popup: vista previa + export
                                            │
                                google_maps_scrape_*.json (v2)
                                   │                      │
                          dashboard (HTTP)        popup: Cargar JSON
                                   │                      │
                                   └──────────┬───────────┘
                              cada origen tiene su propio localStorage
```

La regla que explica casi todo: **el dashboard y el popup son dos orígenes distintos** (`http://127.0.0.1:8000` contra `chrome-extension://…`). Cada uno tiene su `localStorage` y ninguno puede leer el del otro. El archivo JSON es el único canal. Por eso una marca hecha en el dashboard no aparece sola en la extensión: hay que exportar y volver a cargar.

## La extensión: uso

### Modos de búsqueda

- **Usar resultados abiertos**: recorre la lista de Google que ya tenés en la pestaña activa, sin navegar a otro lado.
- **Crear búsquedas por lote**: combina consultas o categorías con ubicaciones y ejecuta una búsqueda por cada combinación en una pestaña dedicada. La pestaña original queda intacta.

### Configuración del lote

1. Elegí **Consulta directa** (términos sueltos) o **Categorías** (buscador sobre el catálogo de 4.274; los grupos se asignan por palabras clave, no hay jerarquía oficial).
2. Elegí un país y una o varias ciudades, regiones o códigos postales. También podés escribir ubicaciones propias, una por línea.
3. Fijá el **máximo por búsqueda** (1–5000, por defecto 500) o activá **Sin límite**.
4. Ajustá la pausa entre locales (2–10 s, por defecto 3 s). No la bajes sin motivo: es la que evita bloqueos.
5. Activá los enriquecimientos que necesites: resultados web de Google, verificación del estado del sitio y/o búsqueda de contactos publicados en la web del negocio.
6. **Iniciar** / **Detener** (cancela la consulta actual y las siguientes).

### Qué extrae

Hasta 38 columnas: datos del local, teléfonos adicionales, emails públicos, redes sociales, resultados web orgánicos del panel, estado del sitio (Activa, Bloqueada 403, Bloqueada por Cloudflare/WAF, Parking, Timeout, Inactiva/Caída) y el bloque completo de Chamber cuando lo revisaste a mano.

Los contactos son **solo los publicados**: lee la portada y una página de contacto reconocible, y toma los `tel:` del sitio. No infiere razón social, emails ni empleados.

### Revisión de Chamber of Commerce

1. Seleccioná una fila y pulsá **🏛 Chamber**.
2. **Buscar en Chamber** consulta el buscador del directorio con nombre y estado, y lista coincidencias por similitud. **Usar esta URL** carga la ficha elegida.
3. **Capturar ficha del perfil** lee la página (reutiliza la pestaña si ya está abierta): categoría, teléfono, email, web, descripción, dirección, horarios, valoración, reseñas, servicios, categorías, medios de pago, empleados, encabezado y su detalle, establecimientos parecidos y reseñas.
4. **Capturar 15 reseñas** pulsa una sola vez *Load More Reviews* dentro de `#ReviewSection` y guarda esa tanda.
5. Si un dato ya cargado difiere del capturado, aparece como **conflicto** con un botón **Usar**: nada se reemplaza en silencio.

La búsqueda y la selección son manuales; la extensión no intenta superar verificaciones del sitio. Si Chamber pide captcha, usá **Abrir búsqueda de Chamber manualmente**.

### Exportar

| Formato | Contenido | Cuándo usarlo |
| --- | --- | --- |
| **CSV** | Todas las columnas, UTF-8 con BOM | Planillas, Excel, importadores |
| **XLSX** | Hoja "Resultados Maps" | Entrega a alguien que solo usa Office |
| **JSON v2** | `schemaVersion`, `meta`, `profiles`, `results` | Dashboard, agentes AI, ida y vuelta de marcas |

El nombre siempre es `google_maps_scrape_<timestamp>.<ext>` y pide ubicación de guardado.

## El dashboard local

`dashboard/` es una app estática: abrís `serve.py`, y listo.

**Por qué no usar `python3 -m http.server`**: no manda cabeceras de caché, Chrome cachea cada `.js` por separado y puede servir un `dashboard-core.js` viejo junto a un `dashboard.js` nuevo. El síntoma es un `ReferenceError` sobre una función que sí está en disco. `serve.py` responde `Cache-Control: no-store` en todo y sirve la raíz del repo, así que el dashboard queda en `/dashboard/`. Si ya tenías la página abierta antes de un cambio, hacé una recarga dura (`Ctrl+Shift+R`) una vez.

### Bandeja (`dashboard/index.html`)

- Califica cada local con una heurística explicable (rating + reseñas + teléfono + salud del sitio, máximo 92): 🔥 calientes, ⚠ con señal (sitio caído, bloqueado o en parking), fríos.
- Cada tarjeta muestra el **"por qué" del score** y un **JSON copiable** para pegarlo en un agente; **Copiar todos** copia el array filtrado.
- **Buscar en Chamber** abre los resultados del directorio con nombre y ubicación. En *Avanzado* queda el flujo por `slug`: pegás la respuesta JSON y lista los perfiles como `https://www.chamberofcommerce.com/<slug>`.
- **Abrir ficha ↗** abre `local.html` con señales de sitio y SEO, herramientas (PageSpeed, `site:`), propuestas de automatización, checklist on-page y prompt copiable.
- **◆ Marcar prospecto** guarda la marca; el chip **◆ Prospectos** filtra la bandeja y la tabla.
- **◆ Marcar sin web · N** marca de una los que no tienen sitio y revierte bajas manuales.
- **Vista tabla** muestra lo mismo en formato compacto.
- Acepta el JSON v2 y también los CSV viejos del scraper (mapeo de encabezados en español, incluidas las columnas de Chamber).

## Modelo de datos: export JSON v2

```json
{
  "schemaVersion": 2,
  "meta": { "source": "...", "scrapedAt": "...", "count": 107, "generator": "maps-scraper 1.0.0" },
  "profiles": {
    "<id estable>": {
      "name": "...", "address": "...",
      "prospect": true,
      "skippedAt": null,
      "opinionAt": "...",
      "chamber": { "status": "Verificado", "profileUrl": "...", "checkedAt": "..." },
      "updatedAt": "..."
    }
  },
  "results": [ { "id": "<id estable>", "name": "...", "prospect": true, "...": "..." } ]
}
```

- **`id` estable**: place id del token `!19s` de la URL de Maps; si no, el `ftid` `0x…:0x…`; si no, el `cid`; como último recurso, nombre + dirección. Sobrevive a recargas y a exports distintos.
- **`profiles` es el documento editable.** Viaja en el archivo y es lo que hace que una marca puesta en el dashboard la adopte el popup, y al revés.
- **`results`** trae cada local con su `id` y su `prospect` ya resuelto desde el índice, para que el archivo se lea igual desde cualquier consumidor.

### Reglas de precedencia al cargar un archivo

1. El índice `profiles` del archivo manda sobre el `prospect` heredado en `results`.
2. Una baja (`skippedAt`) manda sobre una marca.
3. Una entrada con `opinionAt` anterior a la opinión local no la revive: cargar un export viejo no deshace un desmarque posterior, y la carga avisa cuántos perfiles siguen de baja.
4. El puntero de Chamber nunca retrocede: gana el `checkedAt` más nuevo y legible, así que cargar un export anterior no borra una revisión posterior.

`opinionAt` es la fecha de la marca o de la baja; `updatedAt` cambia con cualquier escritura (por ejemplo, aprender el puntero de Chamber). Para forzar desde el JSON un cambio sobre una opinión local más nueva, poné un `opinionAt` posterior o quitá las fechas de esa entrada: sin fechas, el archivo manda y la carga es idempotente.

Al cargar un v1 (o un array plano) se migran los stores viejos `mapsScraper.prospects` / `mapsScraper.prospectSkips` al índice nuevo. Solo se descartan las claves que efectivamente vinieron en ese archivo; una clave vieja nunca pisa una decisión ya tomada en el índice.

Además, en los dos lados: los locales sin sitio web se marcan como prospectos automáticamente (el demo no, para no sembrar el store con datos ficticios), y una baja manual se respeta.

## Fuentes de datos y licencias

Los índices postales por país se derivan de [outscraper/postal-codes-json-xml-csv](https://github.com/outscraper/postal-codes-json-xml-csv), que distribuye datos de [GeoNames](https://www.geonames.org/). Se incluyen solo código postal, localidad y región, en archivos gzip separados por país que la extensión descomprime al elegir un país. Fuente actualizada al 18 de junio de 2024.

El conjunto está publicado bajo [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Esta integración transforma y comprime los registros para búsqueda local; se atribuyen los datos a GeoNames y la conversión a Outscraper. El catálogo de categorías se genera a partir de `categories/categories.txt`.

## Dominios soportados

El content script se inyecta en `/maps/*` y `/search*` de: `google.com`, `google.es`, `google.com.ar`, `google.com.mx`, `google.cl`, `google.com.co`, `google.co.ve`, `google.com.pe` y `google.com.uy` (ver `manifest.json`).

## Arquitectura técnica

- **Popup** (`src/popup/`): configura origen, plan de consultas, límite y enriquecimientos. El lote corre en una pestaña dedicada y el service worker avanza entre búsquedas.
- **Content script** (`content.js`): ejecuta el bucle. Clic sintético sobre la card (`mousedown`/`mouseup`/`click` con coordenadas, no `anchor.click()`, para no perder la SPA), espera activa a que el `h1` del panel cambie al local nuevo, scroll multi-vector del panel (`scrollTop` + `WheelEvent` + `KeyboardEvent` PageDown) y espera del iframe `rvN3ke`. Si pasan 3 scrolls sin elementos nuevos, la lista se considera terminada.
- **Extractor** (`extractor.js`): normaliza rating (coma → punto) y reseñas (solo dígitos), resuelve redirecciones `google.com/url?q=`, y lee el iframe probando tarjetas `.qbsh5d`, selectores estándar y dos fallbacks por enlaces.
- **Service worker** (`background.js`): mantiene resultados y estado del lote en `chrome.storage.session`, actualiza el badge, verifica los sitios, busca contactos públicos y guarda las revisiones de Chamber.
- **Núcleo compartido** (`dashboard/dashboard-core.js`): normalización de registros, limpieza de datos, `id` estable, score y `buildExportDocument()`. Sin dependencias del DOM.
- **Dashboard** (`dashboard/`): bandeja y ficha sobre el mismo export; PapaParse se reutiliza para aceptar los CSV viejos.

### Permisos y por qué están

| Permiso | Para qué |
| --- | --- |
| `storage` | `chrome.storage.session` para resultados y estado del lote |
| `activeTab` | Detectar la pestaña activa al scrapear |
| `scripting` | Inyectar/ejecutar en el contexto de la pestaña |
| `downloads` | Exportar con diálogo de guardado |
| `host_permissions: <all_urls>` | Verificar sitios y leer contactos públicos de cualquier web |
| `host_permissions: *.google.*` | Maps y Local Finder en los dominios soportados |

## Desarrollo

### No hay build

No hay `package.json`, bundler, linter ni tests automatizados. Editás el archivo, recargás y probás a mano. Las librerías de `lib/` se cargan por `<script>` y no se tocan.

### Ciclo de cambio

1. Editá el archivo.
2. **Extension**: `chrome://extensions` → ↻ en la tarjeta. Los cambios de `background.js`, `content.js` y el popup no se aplican sin esa recarga.
3. Recargá la pestaña de Google después de recargar la extensión: el content script viejo sigue vivo en la pestaña.
4. **Dashboard**: `Ctrl+Shift+R` en el navegador. `serve.py` ya evita la caché; la recarga dura es por si quedó una pestaña abierta de antes.

### Dónde tocar cada cosa

| Quiero cambiar… | Archivo(s) |
| --- | --- |
| Selectores CSS de Google | `src/selectors.js`; fallbacks en `extractor.js` y `content.js` |
| Columnas, parseo de rating/reseñas, redirecciones | `src/extractor.js` |
| Esperas, clics sintéticos, fin de lista | `src/content.js` |
| Lote, badge, estado del sitio, contactos, storage | `src/background.js` |
| UI del popup, vista previa, import/export | `src/popup/popup.{html,js,css}` |
| Formulario y captura de Chamber | `src/popup/chamber-review.{html,js,css}` |
| Reglas de marcado, score, `id` estable, export v2 | `dashboard/dashboard-core.js` |
| Bandeja, filtros, tabla | `dashboard/{dashboard.js,dashboard.css,index.html}` |
| Ficha del local | `dashboard/{local.js,local.css,local.html}` |
| Servidor del dashboard y caché | `dashboard/serve.py` |
| Permisos y dominios inyectados | `manifest.json` |

### Extender el alcance

- **Nuevo dominio de Google**: agregá los `matches` del content script y el `host_permissions` en `manifest.json`, y extendé `isGoogleUrl()` en `src/popup/popup.js`. Hoy esa detección solo cubre `.com`, `.es` y `.co`, así que en otros TLDs advertirá aunque el manifest los soporte.
- **Nuevo país postal**: agregá `src/data/locations/<CC>.json.gz` (array de `[código, localidad, región]`) y sumá el código a `src/data/countries.json`.
- **Catálogo de categorías**: `categories/categories.txt` es un Excel renombrado; `src/data/categories.json` es una lista de `{ label, appearances }` derivada de él.

### Debug

| Qué | Cómo |
| --- | --- |
| Popup | Clic derecho sobre el popup → **Inspeccionar** |
| Service worker | `chrome://extensions` → link **service worker** → Console |
| Content script | DevTools de la pestaña de Google (corre a `document_idle`, en todos los frames) |
| Dashboard | DevTools normal; si `dashboard-core.js` quedó viejo, el banner de caché te avisa |

### Checklist de humo manual

1. Scrapeá 3 locales en modo "resultados abiertos" y verificá la vista previa.
2. Exportá JSON y comprobá `schemaVersion: 2` y que cada `results[]` tenga `id`.
3. Cargá el archivo en el dashboard: la bandeja debe mostrar los mismos locales.
4. Marcá un prospecto, **Descargar JSON** y cargalo en el popup: la marca debe aparecer.
5. Abrí una ficha (`local.html`) y verificá el "por qué" del score.

## Limitaciones y problemas comunes

| Síntoma | Causa | Solución |
| --- | --- | --- |
| `ReferenceError: X is not a function` en el dashboard | Chrome mezcló un `.js` viejo con uno nuevo | Usá `serve.py` y `Ctrl+Shift+R` |
| Los cambios en la extensión no se ven | Falta recargar extensión o pestaña | ↻ en `chrome://extensions` y recargá la pestaña de Google |
| El service worker figura "inactive" | Chrome lo duerme; es normal | Se despierta solo al usarlo; inspeccionalo desde el link |
| Resultados vacíos al volver a abrir Chrome | `chrome.storage.session` se borra al cerrar el navegador | Exportá antes de cerrar |
| Columna *Resultados Web* vacía | El iframe `rvN3ke` carga otro dominio o una variante localizada | Esperado; ver abajo |
| El popup avisa que no estás en Google en un TLD soportado | `isGoogleUrl()` solo mira `.com/.es/.co` | Usá un dominio con `.com`, o extendé la función |
| Las marcas no aparecen del otro lado | Orígenes distintos, `localStorage` separado | Exportá el JSON y cargalo del otro lado |
| `Address already in use` | Puerto 8000 ocupado | `--port 8081` |
| Las reseñas de Chamber no aparecen | No se capturaron o el `Load More` no cargó | **Capturar 15 reseñas** con la ficha abierta |
| Contactos incompletos | La web es dinámica, bloquea, o no publica el dato | No hay enriquecimiento pago; no se inventan datos |

- **Selectores frágiles**: Google cambia su DOM seguido. Todo está centralizado en `src/selectors.js` más los fallbacks de `extractor.js`/`content.js` para actualizarlo en un solo lugar.
- **Datos de sesión**: los resultados viven en `chrome.storage.session`; se borran al terminar la sesión del navegador o con **Limpiar todo**.
- **Sin versión publicada**: se carga en modo desarrollador; no hay paquete en la Chrome Web Store.

## Librerías incluidas (vendorizadas en `lib/`)

PapaParse (CSV), SheetJS/XLSX (Excel), Handsontable (grilla de vista previa) y Bootstrap CSS. Las versiones exactas están en el banner de cada archivo donde esté disponible. No hay jQuery: la extensión no lo usa.

## Ética de scraping y responsabilidad

Esta herramienta fue creada con fines académicos y de investigación. Se aconseja usar intervalos de espera razonables para no sobrecargar los servidores y respetar los Términos de Servicio de Google. Los datos que exportás son tu responsabilidad: no está incluida la verificación de bases legales de contacto ni el consentimiento de los negocios relevados.

## Licencia

[MIT](LICENSE) © 2026 Vhpm.

El código de este repositorio —extensión, dashboard y scripts— está bajo MIT. Las librerías vendorizadas en `lib/` se incluyen sin modificaciones y conservan su licencia original (MIT en PapaParse, Bootstrap y en la versión de Handsontable que está en el repo; SheetJS bajo Apache-2.0). Los índices postales derivados de GeoNames/Outscraper mantienen la atribución CC BY 4.0 descrita en [Fuentes de datos y licencias](#fuentes-de-datos-y-licencias).

`categories/categories.txt` no trae un aviso de licencia propio: confirmá su procedencia antes de redistribuirlo como parte de un producto comercial.