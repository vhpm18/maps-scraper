# Plan de migración del frontend: retirar `lib/` y adoptar un stack moderno

> Estado: **PAUSADO — migración pendiente de retomar.**
> Fecha: 2026-12-02
> Alcance: popup de la extensión, página de revisión de Chamber y dashboard local.
> Decisión de stack: **Vue 3 + shadcn-vue** (confirmada por el dueño, 2026-12-02).
> Ejecución: **Fase 0.1 completada** (jQuery eliminado: −88 KB, 0 usos). Fases 0.2–3 sin empezar.

## 1. Resumen ejecutivo

`lib/` contiene 5 librerías vendorizadas que se cargan por `<script>` y suman **1,46 MB** sin minificar el código propio. Tres de ellas están obsoletas o son inseguras, y una (jQuery) **no se usa en ningún lado**.

Se propone un reemplazo en fases:

1. **Fase 0** mata `lib/` sin cambiar de framework: elimina jQuery, reemplaza SheetJS (dos CVEs HIGH), cambia Handsontable por TanStack Table y Bootstrap por Tailwind 4.
2. **Fase 1** introduce Vite como build (multi-entrada: popup, chamber-review, dashboard) y TypeScript incremental.
3. **Fase 2** migra la UI a **Vue 3 + shadcn-vue**, pantalla por pantalla, dejando intactos `content.js` y `background.js`.
4. **Fase 3** cierra con tests, docs y release automatizado.

**Lo que no se toca**: el bucle de scraping (`content.js`), el service worker (`background.js`), el extractor puro (`extractor.js`), el formato JSON v2 y el origen `http://127.0.0.1:8000` del dashboard.

**Decisión tomada**: **Vue 3 + shadcn-vue**. Se descarta React 19 para esta migración; el detalle del camino React queda en §9 por si alguna vez se revisa.

## 2. Inventario actual de `lib/`

| Archivo | Tamaño | Se carga en | Para qué | Estado |
| --- | --- | --- | --- | --- |
| `jquery-3.1.1.min.js` | 88 KB | `popup.html` | — | **Código muerto**: 0 usos de `$(` en todo el repo |
| `handsontable.full.min.js` + `.css` | 580 KB + 24 KB | `popup.html` | Grilla de vista previa | 0.31.1 según el comentario en `popup.js`; sin mantenimiento y solo lo usa el popup |
| `xlsx.full.min.js` | 636 KB | `popup.html` | Export XLSX | **Sin banner de versión**; el paquete npm `xlsx` está congelado en 0.18.5 con dos CVEs HIGH |
| `papaparse.min.js` | 16 KB | `popup.html`, `dashboard/index.html` | Export CSV / import CSV | Sano (5.7.1 actual), se puede mantener |
| `bootstrap.min.css` | 120 KB | `popup.html` | Botones, cards, badges, grid | 3.3.7 (2016); solo 21 clases `btn`, 4 `card`, 4 `badge`, 3 `row`, 2 `container` |

Hallazgos que cambian la conversación:

- **jQuery no se usa.** Se carga una librería de 88 KB en cada apertura del popup para nada. Es el PR más barato y de mayor impacto inmediato.
- **La superficie real de Bootstrap es mínima.** 34 usos de clase en total, y `popup.css` (22 KB) ya impone la identidad visual. No hay que "rehacer el diseño": hay que reemplazar 5 patrones.
- **La XLSX vendorizada no declara versión.** Eso la vuelve no auditable. Los dos advisories del paquete npm son `GHSA-4r6h-8v6p-xvw6` / `CVE-2023-30533` (prototype pollution) y `GHSA-5pgg-2g8v-p4x9` / `CVE-2024-22363` (ReDoS), ambos **HIGH**. Hay que tratarla como potencialmente afectada hasta identificar el build.
- **Handsontable 0.31.1 es de la era MIT** (la edición actual es comercial/no-comercial). El reemplazo no puede ser "actualizar Handsontable": sería un cambio de licencia.

## 3. Restricciones duras

Estas no se negocian en ninguna fase:

| Restricción | Consecuencia de diseño |
| --- | --- |
| **Manifest V3 prohíbe código remoto** | Todo framework va bundleado y empaquetado. No hay CDN, no hay `import` desde URLs. |
| **El producto es autoalojable y offline** | Nada de telemetría ni servicios en la nube. El dashboard no puede depender de una API externa. |
| **El dashboard corre en `http://127.0.0.1:8000`** | Cambiar puerto, host o esquema cambia el origen y **borra las marcas de prospectos** (`localStorage`). El origen se congela. |
| **`dashboard-core.js` es compartido** por popup, chamber-review y ambas páginas del dashboard | Debe seguir siendo un módulo **sin DOM y sin framework**, idealmente tipado y testeado antes de la migración. |
| **JSON v2 es contrato público** | `schemaVersion`, `profiles`, `results` y las reglas de precedencia no cambian. Romperlo rompe las marcas del usuario. |
| **El popup se abre en ~200 ms** | Presupuesto de bundle: **≤ 120 KB gzip** de JS propio + framework + componentes. |
| **Licencias** | Todas las dependencias propuestas son MIT, ISC o Apache-2.0. Se descarta cualquier cosa que obligue a abrir el código del producto o restrinja uso comercial. |

## 4. Opciones evaluadas

| Criterio | A. Vanilla + Vite + Tailwind | B. Vue 3 + shadcn-vue | C. React 19 + shadcn/ui |
| --- | --- | --- | --- |
| Elimina `lib/` | Sí | Sí | Sí |
| Reemplaza Handsontable | TanStack Table (vanilla) | TanStack Table + shadcn Data Table | TanStack Table + shadcn Data Table |
| Build / Node requerido | Sí | Sí | Sí |
| Curva de entrada | Baja | Media | Media |
| Componentes accesibles listos | No (se escriben) | Reka UI (ex Radix Vue) | Radix UI |
| Peso de runtime en el popup | ~0 | ~34 KB gz | ~45 KB gz |
| Madurez del catálogo shadcn | — | `shadcn-vue` 2.9.0 | `shadcn` CLI 4.23.1 |
| Migración de 3.500 líneas de UI | Reescritura manual igual | Componentes por pantalla | Componentes por pantalla |
| Testabilidad | Vitest + happy-dom | Vitest + @vue/test-utils | Vitest + Testing Library |
| Riesgo de la migración | Bajo | Medio | Medio |
| Encaje con el equipo | Alto | Alto | Medio |

### Recomendación (aprobada)

**Fase 0 y Fase 1 con la opción A** (no es un desvío: es el mismo trabajo que necesitaban B y C), y **Fase 2 con la opción B (Vue 3 + shadcn-vue)**. El dueño confirmó B el 2026-12-02; C queda descartada.

Por qué B y no C:

- `shadcn-vue` usa **Reka UI**, el sucesor directo de Radix Vue: misma calidad de accesibilidad que `shadcn/ui`, con componentes Vue idiomáticos.
- El template de Vue compila a código más chico que React + `react-dom` para una UI de este tamaño, y el popup es sensible al peso.
- La reactividad granular de Vue mapea bien sobre el estado actual: hoy el popup mantiene objetos mutables y llama `refreshGrid()` a mano; `reactive`/`computed` reemplaza ese patrón sin reescribir los modelos.
- El plan de fases es **idéntico** para B y C. Cambiar de opinión después de la Fase 1 cuesta solo la Fase 2.

Por qué no saltear la Fase 0:

- Si se hace framework primero, los CVEs de XLSX y el peso de Handsontable viajan dentro del bundle nuevo y se vuelven más difíciles de aislar. La Fase 0 se puede mergear y shippear sola.

## 5. Arquitectura objetivo

```text
maps-scraper/
├── package.json                 # pnpm; scripts: dev, build, test, typecheck
├── vite.config.ts               # multi-entrada + CRXJS
├── tsconfig.json
├── src/
│   ├── background.js            # SIN framework (se puede tipar después)
│   ├── content.js               # SIN framework: bucle de automatización
│   ├── extractor.js             # SIN framework: lógica pura
│   ├── selectors.js
│   ├── core/                    # ← ex dashboard/dashboard-core.js
│   │   ├── normalize.ts         # normalización y limpieza
│   │   ├── profile-id.ts        # id estable
│   │   ├── score.ts             # heurística explicable
│   │   └── export-document.ts   # builder JSON v2
│   ├── ui/                      # componentes shadcn-vue
│   ├── popup/                   # app Vue (entrada Vite)
│   ├── chamber-review/          # app Vue (entrada Vite)
│   └── dashboard/
│       ├── inbox/               # app Vue (entrada Vite)
│       └── local/               # app Vue (entrada Vite)
├── dashboard/serve.py           # sirve dist/, conserva no-store
└── dist/                        # build; NO se commitea
```

Decisiones estructurales:

1. **`core/` sale de `dashboard/`.** El núcleo compartido deja de vivir dentro de una app. Se convierte en módulo puro con tipos y tests, y lo importan las cuatro UIs.
2. **Un solo Vite build con cuatro entradas.** `@crxjs/vite-plugin` (3.0.0) genera `manifest.json` y respeta MV3. Alternativa: `vite-plugin-web-extension` (4.5.1).
3. **`dist/` no se commitea.** La promesa "sin build" se mantiene para el usuario final publicando un `.zip` en cada Release; el contribuyente sí necesita Node.
4. **El dashboard compilado se sirve con `serve.py` igual que hoy**: mismo host y mismo puerto, `Cache-Control: no-store`. Vite dev (5173) sería otro origen y vaciaría las marcas; para desarrollo se usa `pnpm build --watch` + `serve.py`, no el dev server.
5. **Sin Next/Nuxt.** No hace falta SSR, ni rutas, ni servidor. Meter un meta-framework acá suma build y configuración sin devolver nada.

## 6. Plan por fases

Cada fase es mergeable y deja el producto funcionando. Los tamaños son de PRs, no de tiempo.

### Fase 0 — Limpieza de `lib/` (1–2 PRs, ≤ 400 líneas c/u)

| # | Tarea | Detalle |
| --- | --- | --- |
| 0.1 | Borrar jQuery ✅ | Quitar `<script>` de `popup.html` y el archivo. Verificado: Handsontable y PapaParse solo lo detectan de forma condicional, así que no lo necesitan. |
| 0.2 | Reemplazar Bootstrap | Migrar los 5 patrones usados (`btn`, `card`, `badge`, `row`, `container`) a clases propias en `popup.css`. Sin framework de CSS todavía si se quiere aislar el riesgo. |
| 0.3 | Reemplazar XLSX | Sustituir por `write-excel-file` (4.1.1, MIT, 1 dependencia) para escribir; no se lee XLSX en ningún flujo. Alternativa: `exceljs` (4.4.0) si se necesita lectura futura. |
| 0.4 | Handsontable → TanStack Table | `@tanstack/table-core` + render propio, o la tabla del catálogo shadcn si ya se adoptó Tailwind. Mantener el límite de 1000 filas y agregar virtualización. |
| 0.5 | PapaParse | Mantener, pero pasar a import de módulo cuando exista build (Fase 1). |

**Criterios de aceptación**

- `lib/` deja de existir o queda vacío; `grep -r "lib/" src dashboard` sin resultados.
- El popup abre sin errores de consola y la vista previa ordena y redimensiona igual que antes.
- Export CSV, XLSX y JSON producen archivos equivalentes a los actuales (comparación byte a byte del JSON; para XLSX, comparación de celdas con un script).
- Tamaño del popup: −1,4 MB de recursos, sin regresiones visuales.

**Rollback**: revertir el PR. Ninguna fase 0 cambia el formato de datos.

### Fase 1 — Build + TypeScript (2–3 PRs)

| # | Tarea | Detalle |
| --- | --- | --- |
| 1.1 | `package.json` + Vite | `pnpm`, scripts `dev/build/test/typecheck`, `vite.config.ts` con multi-entrada. Sin framework todavía: solo bundle de los JS actuales. |
| 1.2 | `manifest.json` desde `public/` | CRXJS genera el manifest; `popup.html` y `chamber-review.html` pasan a ser entradas. Iconos y `src/data/**` se copian como assets. |
| 1.3 | Extraer `core/` | Mover `dashboard-core.js` a `src/core/` como módulos tipados. **Sin cambios de comportamiento.** |
| 1.4 | Tests del núcleo | Vitest 5.1.2. Casos: `stableProfileId` (place id, ftid, cid, nombre+dirección), precedencias de carga, `buildExportDocument`, migración v1→v2. Son la red que protege la migración de UI. |
| 1.5 | `serve.py` apunta a `dist/` | Mismo `--bind`/`--port`, mismo `no-store`. Documentar el flujo de build en el README. |
| 1.6 | Release con `.zip` | GitHub Actions: build + adjuntar `maps-scraper-<version>.zip` a la Release, para quien no quiera compilar. |

**Criterios de aceptación**

- `pnpm build` produce `dist/` cargable como extensión sin steps manuales.
- `pnpm test` corre en CI y cubre el núcleo.
- El dashboard servido desde `dist/` conserva las marcas ya guardadas en `http://127.0.0.1:8000`.
- El flujo de contribución queda escrito en el README (Node 24, pnpm 12).

**Riesgo principal**: el repo deja de ser "clonar y cargar". Se mitiga con el `.zip` de Release y con un `.nvmrc`.

### Fase 2 — Vue 3 + shadcn-vue (1 PR por pantalla)

Orden por riesgo creciente y por dependencia:

| # | Pantalla | Archivo actual | Notas |
| --- | --- | --- | --- |
| 2.1 | Ficha del local | `dashboard/local.js` (413) | Pantalla de solo lectura, sin estado compartido. Sirve para validar el stack. |
| 2.2 | Bandeja | `dashboard/dashboard.js` (700) | Filtros, tabla, marcas. Usar `computed` para el score y el filtro. |
| 2.3 | Revisión de Chamber | `chamber-review.js` (765) | Formulario con conflictos; `reka-ui` cubre diálogos y campos. |
| 2.4 | Popup | `popup.js` (1611) | La más grande. Partir en subcomponentes: configuración, lote, resultados, export. |
| 2.5 | Estilos | `popup.css` (22 KB), `dashboard.css`, `local.css` | Migrar a tokens de Tailwind 4 + las variables ya existentes. |

Dependencias de la Fase 2 (versiones verificadas contra npm el 2026-12-02):

| Paquete | Versión | Licencia |
| --- | --- | --- |
| `vue` | 3.5.46 | MIT |
| `vite` | 8.4.1 | MIT |
| `@vitejs/plugin-vue` | 6.1.1 | MIT |
| `tailwindcss` + `@tailwindcss/vite` | 4.3.5 | MIT |
| `shadcn-vue` (CLI) | 2.9.0 | MIT |
| `reka-ui` | 2.12.0 | MIT |
| `@tanstack/vue-table` | 9.3.1 | MIT |
| `@tanstack/vue-virtual` | 3.13.57 | MIT |
| `@lucide/vue` | 1.86.0 | ISC |
| `class-variance-authority` | 0.7.1 | Apache-2.0 |
| `tailwind-merge` | 3.7.3 | MIT |
| `clsx` | 2.1.1 | MIT |

Notas de implementación:

- **Estado**: hoy el popup muta objetos y re-renderiza a mano. Pasar a `reactive` + `computed`, sin Pinia en una primera instancia (el estado no se comparte entre ventanas; el `background` es el dueño del estado pesado).
- **Virtualización**: con TanStack Virtual se puede subir el límite de 1000 filas de la vista previa, pero eso es un cambio de producto: se decide aparte.
- **Iconos**: `lucide-vue-next` está deprecado; usar `@lucide/vue`.
- **i18n**: hoy los textos están en español dentro del HTML. No se introduce i18n en esta migración.

**Criterios de aceptación por pantalla**

- Paridad funcional verificada contra el checklist de humo del README.
- Sin errores de consola; sin `localStorage` nuevo.
- Presupuesto: JS del popup ≤ 120 KB gzip; primera pintura del popup sin regresión perceptible.

### Fase 3 — Cierre (1 PR)

- Retirar código muerto (`lib/`, shims, estilos huérfanos).
- README: requisitos, comandos, arquitectura de `src/core` y `src/ui`.
- `docs/` con el contrato JSON v2 versionado (hoy vive en el README).
- Activar `vitest` en CI junto con `vue-tsc --noEmit`.

## 7. Estrategia de PRs

- Un PR por fila de las tablas anteriores. Ninguno supera las 400 líneas sin `size:exception`.
- Orden estricto: **0 → 1.3/1.4 → 1.1/1.2 → 1.5/1.6 → 2.x**. Los tests del núcleo (1.4) van antes que cualquier UI nueva.
- `content.js` y `background.js` no se tocan en ninguna fase: si un PR los modifica, está fuera de alcance.
- Cada PR de la Fase 2 incluye captura o grabación de la pantalla migrada, para revisión visual.

## 8. Riesgos

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| Cambiar el origen del dashboard borra marcas | Alto | Congelar `127.0.0.1:8000`; nunca usar el dev server de Vite para probar marcas |
| XLSX vendorizada vulnerable | Alto | Fase 0.3 antes de cualquier otra cosa; identificar la versión del build actual para el aviso |
| Regresión sin tests | Medio | Fase 1.4 primero: tests del núcleo y del contrato v2 |
| Bundle del popup demasiado grande | Medio | Presupuesto de 120 KB gz medido en CI (`rollup-plugin-visualizer`) |
| Regresión visual en el popup (80 % de los ingresos de uso) | Medio | Migrarlo último; checklist de humo + capturas |
| Contribuyentes sin Node | Bajo | `.zip` en cada Release |
| Divergencia entre `core` y lo que esperan exports viejos | Alto | Fixtures de exports reales (anonimizados) como golden files |
| El catálogo shadcn no cubre un patrón del popup | Bajo | Se escribe el componente con `reka-ui`; shadcn es una base, no un techo |

## 9. Decisiones pendientes

1. ~~**Vue 3 o React 19.**~~ **Decidido: Vue 3 + shadcn-vue.** Si alguna vez se revisa, el camino React sería: `react` 19.3.1, `@vitejs/plugin-react` 6.3.1, `shadcn` CLI 4.23.1, `radix-ui` 1.8.1, `@tanstack/react-table` 9.3.1, `lucide-react` 1.86.0. El resto del plan no cambia.
2. **¿Se sube el límite de 1000 filas de la vista previa?** Requiere virtualización y cambia el comportamiento del producto.
3. **¿Se commitea `dist/`?** Recomendación: no, y publicar `.zip` en Releases. La alternativa (commitear el build) evita Node al contribuyente pero ensucia el historial en cada release.
4. **¿Se migra `chamber-review` a Vue o se deja vanilla hasta el final?** Es la pantalla menos usada; puede quedar para después del popup.
5. **`background.js` (2466 líneas) y `content.js` (512 líneas)**: quedan sin framework. Se pueden tipar con `// @ts-check` y JSDoc en un PR aparte, sin migrarlos.

## 10. Referencias

Verificadas el 2026-12-02.

- Vue 3: <https://vuejs.org> · npm `vue@3.5.46`
- Vite: <https://vite.dev> · npm `vite@8.4.1`
- shadcn-vue: <https://www.shadcn-vue.com> · npm `shadcn-vue@2.9.0`
- Reka UI: <https://reka-ui.com> · npm `reka-ui@2.12.0`
- shadcn/ui (camino React): <https://ui.shadcn.com> · npm `shadcn@4.23.1`
- Tailwind CSS 4: <https://tailwindcss.com> · npm `tailwindcss@4.3.5`
- TanStack Table: <https://tanstack.com/table> · npm `@tanstack/vue-table@9.3.1`
- CRXJS: <https://crxjs.dev> · npm `@crxjs/vite-plugin@3.0.0`
- Chrome MV3, código remoto prohibido: <https://developer.chrome.com/docs/extensions/develop/migrate/improve-security>
- SheetJS CE fuera de npm: <https://docs.sheetjs.com/docs/getting-started/installation/nodejs>
- Advisory prototype pollution: <https://github.com/advisories/GHSA-4r6h-8v6p-xvw6>
- Advisory ReDoS: <https://github.com/advisories/GHSA-5pgg-2g8v-p4x9>