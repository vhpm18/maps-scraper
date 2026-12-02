/**
 * Maps Scraper - Popup Script (popup.js)
 * 
 * Configura búsquedas, coordina el scraping, inicializa Handsontable y exporta datos.
 */

let hot = null;
let scrapedData = [];
let chamberSyncFailed = false;
let selectedRecordIdentity = null;
let selectedRecord = null;
let prospectsFilter = false;
let profileStore = {};
let importNote = "";
const profileIdCache = new WeakMap();
let activeTabId = null;
let activeTabUrl = "";
let isBatchScraping = false;
let isScrapingActive = false;
let categoryIndex = [];
let selectedCategories = new Set();
let locationRegions = [];
let loadedCountryCode = "";
let selectedLocations = new Map();
let visibleLocationRegions = [];
let expandedRegions = new Set();
let locationSearchTimer = null;
const MAX_PICKER_RESULTS = 60;
const MAX_LOCATION_SEARCH_CITIES_PER_REGION = 10;
const popularCategoryLabelsEs = new Map([
  ["doctor", "Doctor"],
  ["dentist", "Dentista"],
  ["insurance agency", "Agencia de seguros"],
  ["attorney", "Abogado (attorney)"],
  ["real estate agency", "Agencia inmobiliaria"],
  ["real estate agent", "Agente inmobiliario (real estate agent)"],
  ["restaurant", "Restaurante"],
  ["beauty salon", "Salón de belleza"],
  ["auto repair shop", "Taller de reparación de autos"],
  ["corporate office", "Oficina corporativa"],
  ["medical clinic", "Clínica médica"],
  ["pharmacy", "Farmacia"],
  ["general contractor", "Contratista general"],
  ["electrician", "Electricista"],
  ["plumber", "Plomero"],
  ["accountant", "Contador"],
  ["lawyer", "Abogado"],
  ["veterinarian", "Veterinario"]
]);
const categoryGroups = [
  { id: "food", label: "Comida y restaurantes", pattern: /\b(restaurant|food|cafe|coffee|bakery|pizza|bar|deli|cater\w*|ice cream|sandwich|grocery|supermarket|brewery|winery|seafood|steakhouse|sushi|fast food)\b/i },
  { id: "health", label: "Salud", pattern: /\b(doctor|dentist|medical|clinic|hospital|pharmacy|physician|therap\w*|chiropr\w*|optometr\w*|eye care|veterinar\w*|urgent care|health|counselor|internist|psycholog\w*|pediatrician|nurse practitioner|obstetrician|gynecolog\w*|orthopedic|surgeon|cardiolog\w*|psychiatr\w*|social worker|podiatrist|ophthalm\w*|general practitioner|speech patholog\w*|radiolog\w*|oncolog\w*|urolog\w*|anesthesiolog\w*|gastroenterolog\w*|nutritionist|orthodontist|dermatolog\w*|neurolog\w*|nephrolog\w*|pulmonolog\w*|audiolog\w*|nurse|alternative medicine|addiction treatment|assisted living|weight loss|patholog\w*|acupunctur\w*|midwife|surgical center)\b/i },
  { id: "automotive", label: "Automoción", pattern: /\b(auto|car|vehicle|tire|mechanic|motorcycle|truck|car wash|dealership|automotive|taxi|towing|gas station)\b/i },
  { id: "beauty", label: "Belleza y bienestar", pattern: /\b(beauty|salon|spa|hair|nail|barber|massage|cosmetic|fitness|gym|yoga|wellness|personal trainer)\b/i },
  { id: "home", label: "Hogar y construcción", pattern: /\b(contractor|construction|plumb\w*|electric\w*|roof\w*|home|hardware|hvac|landscap\w*|lawn\w*|painter|flooring|remodel\w*|builder|fenc\w*|locksmith|house cleaning|carpet cleaning|tree service|pest control|apartment|condominium|housing|building|self-storage|storage facility|garage door|welder|cabinet maker|appliance repair|handyman|painting|water damage|dry cleaner|laundromat|janitorial|cleaning service|pressure washing|garden center)\b/i },
  { id: "finance", label: "Finanzas", pattern: /\b(atm|bank|money transfer|mortgage|investment|tax preparation|account\w*|financial|lender|broker|credit union|loan|currency exchange)\b/i },
  { id: "professional", label: "Servicios profesionales", pattern: /\b(lawyer|attorney|law firm|insurance|real estate|consult\w*|marketing|office|agency|business|notary|property|legal services|architect|interior design|engineer|photographer|designer|title company|private investigator|professional services|passport photo processor)\b/i },
  { id: "retail", label: "Tiendas", pattern: /\b(store|shop|clothing|jewel\w*|market|furniture|retail|boutique|department|electronics|florist|bookstore|shopping mall|wholesaler)\b/i },
  { id: "leisure", label: "Turismo y ocio", pattern: /\b(hotel|lodging|motel|bed & breakfast|travel|tour|museum|park|camping|campground|tourist|attraction|theater|theatre|zoo|aquarium|event|entertainment|historical landmark|art gallery|hiking|river|lake|mountain|ravine|waterfall|natural feature|nature preserve|movie rental|night club|party equipment rental|playground|fishing charter|boat ramp)\b/i },
  { id: "transport", label: "Transporte y movilidad", pattern: /\b(bus stop|bus station|transport\w*|parking|airport|train station|rail|ferry|shipping|mailing|postal|trucking|distribution service|moving company|mover|logistics|freight|transit)\b/i },
  { id: "education", label: "Educación", pattern: /\b(school|day care|daycare|preschool|college|university|education|educational|tutoring|training center|kindergarten|child care|dance school|martial arts school)\b/i },
  { id: "community", label: "Comunidad y servicios públicos", pattern: /\b(church|religious|non-profit|nonprofit|association|social service|community|cemetery|fire station|police|government|public service|city hall|library|community center|water utility|garbage collection|waste management|recycling|fraternal organization)\b/i },
  { id: "technology", label: "Tecnología y medios", pattern: /\b(software|computer|website|web design|video production|radio broadcaster|media company|graphic design|internet service|technology|it company|recording studio|publisher|artist|commercial printer|telecommunications)\b/i },
  { id: "industry", label: "Industria y agricultura", pattern: /\b(manufacturer|farm|ranch|warehouse|industrial|factory|supplier|production|agriculture|metal fabricator)\b/i },
  { id: "pets", label: "Mascotas y animales", pattern: /\b(pet|dog|cat|animal|kennel|breeder|groomer|trainer)\b/i },
  { id: "other", label: "Otros servicios", pattern: /.*/i }
];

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
  { data: "additionalPhones", title: "Teléfonos adicionales" },
  { data: "emails", title: "Emails públicos" },
  { data: "socialProfiles", title: "Redes sociales" },
  { data: "plusCode", title: "Plus Code" },
  { data: "hours", title: "Horarios" },
  { data: "webResults", title: "Resultados Web" },
  { data: "chamberOfCommerceStatus", title: "Estado Chamber" },
  { data: "chamberOfCommerceUrl", title: "Perfil Chamber" },
  { data: "chamberOfCommerceCategory", title: "Categoría Chamber" },
  { data: "chamberOfCommerceDescription", title: "Descripción Chamber" },
  { data: "chamberOfCommerceEmail", title: "Email Chamber" },
  { data: "chamberOfCommercePhone", title: "Teléfono Chamber" },
  { data: "chamberOfCommerceWebsite", title: "Web Chamber" },
  { data: "chamberOfCommerceAddress", title: "Dirección Chamber" },
  { data: "chamberOfCommerceHours", title: "Horarios Chamber" },
  { data: "chamberOfCommerceRating", title: "Valoración Chamber" },
  { data: "chamberOfCommerceReviews", title: "Reseñas Chamber" },
  { data: "chamberOfCommerceServices", title: "Servicios Chamber" },
  { data: "chamberOfCommerceCategories", title: "Categorías Chamber" },
  { data: "chamberOfCommercePayment", title: "Pagos Chamber" },
  { data: "chamberOfCommerceEmployees", title: "Empleados Chamber" },
  { data: "chamberOfCommerceHeader", title: "Encabezado Chamber" },
  { data: "chamberOfCommerceHeaderDetail", title: "Detalle del encabezado" },
  { data: "chamberOfCommerceSimilarSummary", title: "Similares Chamber" },
  { data: "chamberOfCommerceBreadcrumb", title: "Ruta Chamber" },
  { data: "chamberOfCommerceReviewCount", title: "Reseñas capturadas" },
  { data: "chamberOfCommerceReviewsLatest", title: "Última reseña Chamber" },
  { data: "chamberOfCommerceCheckedAt", title: "Revisado Chamber" },
  { data: "mapsUrl", title: "URL de Maps" },
  { data: "scrapedAt", title: "Fecha Captura" }
];

document.addEventListener("DOMContentLoaded", () => {
  initUI();
  initHandsontable();
  reloadProspects();
  detectActiveTabAndPing();
  loadCategories().catch((error) => {
    document.getElementById("categoryTotal").textContent = "No se pudo cargar el catálogo.";
    console.error("[Maps Scraper] No se pudieron cargar las categorías:", error);
    showWarning(error.message);
  });
  loadCountryOptions().catch((error) => {
    document.getElementById("locationStatus").textContent = error.message;
    document.getElementById("locationStatus").classList.add("location-error");
    console.error("[Maps Scraper] No se pudo cargar la lista de países:", error);
  });
});

// Inicializar elementos de UI y Listeners
function initUI() {
  const delayInput = document.getElementById("delayInput");
  const delayVal = document.getElementById("delayVal");

  // Slider de delay
  delayInput.addEventListener("input", (e) => {
    delayVal.textContent = `${e.target.value} s`;
  });

  document.querySelectorAll('input[name="searchMode"]').forEach((input) => {
    input.addEventListener("change", updateSearchMode);
  });
  document.querySelectorAll("[data-query-mode]").forEach((button) => {
    button.addEventListener("click", () => updateQueryMode(button.dataset.queryMode));
  });
  document.getElementById("categorySearch").addEventListener("input", renderCategoryPicker);
  document.getElementById("categoryGroupSelect").addEventListener("change", renderCategoryPicker);
  document.getElementById("categoryResults").addEventListener("change", onCategorySelectionChange);
  document.getElementById("selectedCategories").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-category]");
    if (!button) return;
    selectedCategories.delete(button.dataset.removeCategory);
    renderCategoryPicker();
    const nextCategoryChip = document.querySelector("#selectedCategories [data-remove-category]");
    if (nextCategoryChip) nextCategoryChip.focus();
    else document.getElementById("categorySearch").focus();
  });
  document.getElementById("clearCategoriesBtn").addEventListener("click", () => {
    selectedCategories.clear();
    renderCategoryPicker();
  });
  document.getElementById("toggleVisibleCategoriesBtn").addEventListener("click", () => {
    const visibleCategories = getVisibleCategories().slice(0, MAX_PICKER_RESULTS);
    const visibleSelected = visibleCategories.filter((category) => selectedCategories.has(category.label)).length;
    if (visibleSelected === visibleCategories.length) {
      visibleCategories.forEach((category) => selectedCategories.delete(category.label));
    } else {
      visibleCategories.forEach((category) => selectedCategories.add(category.label));
    }
    renderCategoryPicker();
  });
  document.getElementById("countrySelect").addEventListener("change", (event) => {
    loadPostalLocations(event.target.value);
  });
  document.getElementById("locationSearch").addEventListener("input", () => {
    clearTimeout(locationSearchTimer);
    locationSearchTimer = setTimeout(renderLocationResults, 120);
  });
  document.getElementById("locationResults").addEventListener("click", (event) => {
    const button = event.target.closest("[data-expand-region]");
    if (!button) return;
    const regionName = button.dataset.expandRegion;
    if (expandedRegions.has(regionName)) expandedRegions.delete(regionName);
    else expandedRegions.add(regionName);
    renderLocationResults();
    document.querySelector(`[data-expand-region="${CSS.escape(regionName)}"]`)?.focus();
  });
  document.getElementById("locationResults").addEventListener("change", onLocationSelectionChange);
  document.getElementById("selectAllRegionsBtn").addEventListener("click", () => {
    for (const region of locationRegions) selectLocationRegion(region);
    renderLocationPicker();
  });
  document.getElementById("clearLocationsBtn").addEventListener("click", () => {
    selectedLocations.clear();
    renderLocationPicker();
  });
  document.getElementById("selectedLocations").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-location]");
    if (!button) return;
    selectedLocations.delete(button.dataset.removeLocation);
    renderLocationPicker();
    const nextLocationChip = document.querySelector("#selectedLocations [data-remove-location]");
    if (nextLocationChip) nextLocationChip.focus();
    else document.getElementById("locationSearch").focus();
  });
  document.getElementById("termsInput").addEventListener("input", updateQuerySummary);
  document.getElementById("locationsInput").addEventListener("input", updateQuerySummary);
  document.getElementById("customLocationsEnabled").addEventListener("change", updateCustomLocations);
  document.getElementById("exactMatchInput").addEventListener("change", updateQuerySummary);
  document.getElementById("allResultsInput").addEventListener("change", updateLimitControl);

  // Botones de acción
  document.getElementById("startBtn").addEventListener("click", startScraping);
  document.getElementById("stopBtn").addEventListener("click", stopScraping);
  document.getElementById("clearBtn").addEventListener("click", clearData);
  document.getElementById("csvBtn").addEventListener("click", exportCSV);
  document.getElementById("xlsxBtn").addEventListener("click", exportXLSX);
  document.getElementById("jsonBtn").addEventListener("click", exportJSON);
  document.getElementById("reviewChamberBtn").addEventListener("click", openChamberReview);
  document.getElementById("loadJsonBtn").addEventListener("click", () => {
    document.getElementById("loadJsonInput").click();
  });
  document.getElementById("loadJsonInput").addEventListener("change", handleLoadJsonFile);
  document.getElementById("prospectBtn").addEventListener("click", toggleSelectedProspect);
  document.getElementById("prospectsFilterBtn").addEventListener("click", toggleProspectsFilter);
  updateSearchMode();
  updateQueryMode("plain");
  updateCustomLocations();
  updateLimitControl();
}

function getSearchMode() {
  return document.querySelector('input[name="searchMode"]:checked')?.value || "current";
}

function updateSearchMode() {
  const isBatch = getSearchMode() === "batch";
  document.getElementById("queryBuilder").hidden = !isBatch;
  document.getElementById("startBtn").innerHTML = isBatch
    ? '<span class="btn-icon">▶</span> Iniciar lote de búsquedas'
    : '<span class="btn-icon">▶</span> Iniciar Scraping';
  updateSearchModeAvailability();
  if (isBatch && !chamberSyncFailed && document.getElementById("statusBadge").classList.contains("error")) {
    clearWarning();
  }
  updateQuerySummary();
  updateStartAvailability();
}

function updateQueryMode(mode) {
  document.querySelectorAll("[data-query-mode]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.queryMode === mode));
  });
  const isPlain = mode === "plain";
  document.getElementById("categoryPicker").hidden = isPlain;
  document.getElementById("termsLabel").hidden = !isPlain;
  document.getElementById("termsInput").hidden = !isPlain;
  updateSearchModeAvailability();
  updateQuerySummary();
}

function updateSearchModeAvailability() {
  document.querySelectorAll(".search-setup input, .search-setup select, .search-setup textarea, .search-setup button:not(#startBtn):not(#stopBtn)")
    .forEach((input) => { input.disabled = isScrapingActive; });
  document.getElementById("locationsInput").disabled =
    !document.getElementById("customLocationsEnabled").checked || isScrapingActive;
  document.getElementById("stopBtn").disabled = !isScrapingActive;
  updateLimitControl();
}

function getQueryMode() {
  return document.querySelector('[data-query-mode][aria-pressed="true"]')?.dataset.queryMode || "plain";
}

function getCategoryGroup(category) {
  return categoryGroups.find((group) => group.pattern.test(category))?.id || "other";
}

function getCategoryDisplayName(category) {
  return popularCategoryLabelsEs.get(normalizeSearchText(category)) || category;
}

function getVisibleCategories() {
  const search = normalizeSearchText(document.getElementById("categorySearch").value.trim());
  const groupId = document.getElementById("categoryGroupSelect").value;
  return categoryIndex.filter((category) =>
    (!groupId || getCategoryGroup(category.label) === groupId) &&
    (!search || normalizeSearchText(`${category.label} ${getCategoryDisplayName(category.label)}`).includes(search))
  );
}

async function loadCategories() {
  const response = await fetch(chrome.runtime.getURL("src/data/categories.json"));
  if (!response.ok) {
    throw new Error(`No se pudo cargar el catálogo de categorías (${response.status}).`);
  }
  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new Error("El catálogo de categorías tiene un formato no válido.");
  }
  categoryIndex = data
    .filter((category) => typeof category.label === "string")
    .sort((a, b) => b.appearances - a.appearances);
  const groupSelect = document.getElementById("categoryGroupSelect");
  categoryGroups.forEach((group) => {
    const option = document.createElement("option");
    option.value = group.id;
    const groupCount = categoryIndex.filter((category) => getCategoryGroup(category.label) === group.id).length;
    option.textContent = `${group.label} (${groupCount.toLocaleString("es")})`;
    groupSelect.append(option);
  });
  document.getElementById("categoryTotal").textContent =
    `${categoryIndex.length.toLocaleString("es")} categorías`;
  renderCategoryPicker();
}

function renderCategoryPicker() {
  const results = document.getElementById("categoryResults");
  const empty = document.getElementById("categoryEmpty");
  const visibleCategories = getVisibleCategories();
  results.replaceChildren();
  visibleCategories.slice(0, MAX_PICKER_RESULTS).forEach((category) => {
    const label = document.createElement("label");
    label.className = "picker-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedCategories.has(category.label);
    checkbox.dataset.category = category.label;
    const title = document.createElement("span");
    title.textContent = getCategoryDisplayName(category.label);
    const frequency = document.createElement("small");
    frequency.textContent = category.appearances.toLocaleString("es");
    label.append(checkbox, title, frequency);
    results.append(label);
  });
  empty.hidden = visibleCategories.length > 0 && visibleCategories.length <= MAX_PICKER_RESULTS;
  empty.textContent = visibleCategories.length
    ? `Mostrando ${MAX_PICKER_RESULTS} de ${visibleCategories.length.toLocaleString("es")}. Escribe más para afinar la búsqueda.`
    : "No encontramos categorías con esos filtros.";
  syncCategoryPickerSelections();
}

function syncCategoryPickerSelections() {
  const results = document.getElementById("categoryResults");
  results.querySelectorAll("input[data-category]").forEach((checkbox) => {
    checkbox.checked = selectedCategories.has(checkbox.dataset.category);
  });
  const count = document.getElementById("categorySelectionCount");
  count.textContent =
    `${selectedCategories.size.toLocaleString("es")} ${selectedCategories.size === 1 ? "seleccionada" : "seleccionadas"}`;
  document.getElementById("clearCategoriesBtn").disabled = selectedCategories.size === 0;
  const visibleCategories = getVisibleCategories().slice(0, MAX_PICKER_RESULTS);
  const visibleSelected = visibleCategories.filter((category) => selectedCategories.has(category.label)).length;
  const toggleButton = document.getElementById("toggleVisibleCategoriesBtn");
  toggleButton.disabled = visibleCategories.length === 0;
  toggleButton.textContent =
    visibleCategories.length > 0 && visibleSelected === visibleCategories.length
      ? "Quitar mostradas"
      : "Seleccionar mostradas";
  renderSelectedCategories();
  updateQuerySummary();
}

function onCategorySelectionChange(event) {
  const checkbox = event.target;
  if (!(checkbox instanceof HTMLInputElement)) return;
  if (!checkbox.dataset.category) return;
  if (checkbox.checked) selectedCategories.add(checkbox.dataset.category);
  else selectedCategories.delete(checkbox.dataset.category);
  syncCategoryPickerSelections();
}

function renderSelectedCategories() {
  const container = document.getElementById("selectedCategories");
  container.replaceChildren();
  const selected = Array.from(selectedCategories);
  selected.slice(0, 16).forEach((category) => {
    const chip = document.createElement("span");
    chip.className = "selected-category";
    const name = document.createElement("span");
    name.textContent = getCategoryDisplayName(category);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.dataset.removeCategory = category;
    remove.setAttribute("aria-label", `Quitar categoría ${getCategoryDisplayName(category)}`);
    remove.textContent = "×";
    chip.append(name, remove);
    container.append(chip);
  });
  if (selected.length > 16) {
    const overflow = document.createElement("span");
    overflow.className = "selected-category-overflow";
    overflow.textContent = `+${(selected.length - 16).toLocaleString("es")} más`;
    container.append(overflow);
  }
}

async function loadCountryOptions() {
  const response = await fetch(chrome.runtime.getURL("src/data/countries.json"));
  if (!response.ok) {
    throw new Error(`No se pudo cargar la lista de países (${response.status}).`);
  }
  const codes = await response.json();
  if (!Array.isArray(codes)) {
    throw new Error("La lista de países tiene un formato no válido.");
  }
  const names = new Intl.DisplayNames(["es"], { type: "region" });
  const select = document.getElementById("countrySelect");
  codes.sort((a, b) => names.of(a).localeCompare(names.of(b), "es"));
  codes.forEach((code) => {
    const option = document.createElement("option");
    option.value = code;
    const countryName = names.of(code) || code;
    option.dataset.countryName = countryName;
    option.textContent = `${getCountryFlag(code)} ${countryName}`;
    select.append(option);
  });
}

function getCountryFlag(countryCode) {
  if (!/^[A-Z]{2}$/.test(countryCode)) return "";
  return Array.from(countryCode, (letter) => String.fromCodePoint(127397 + letter.charCodeAt(0))).join("");
}

function getSelectedCountryName() {
  const option = document.getElementById("countrySelect").selectedOptions[0];
  return option?.dataset.countryName || "";
}

async function loadPostalLocations(countryCode) {
  const search = document.getElementById("locationSearch");
  const status = document.getElementById("locationStatus");
  const results = document.getElementById("locationResults");
  search.value = "";
  search.disabled = true;
  results.replaceChildren();
  results.hidden = true;
  locationRegions = [];
  loadedCountryCode = "";
  expandedRegions.clear();
  document.getElementById("selectAllRegionsBtn").disabled = true;
  status.classList.remove("location-error");
  if (!countryCode) {
    status.textContent = "Elige un país para ver sus regiones y ciudades.";
    return;
  }

  const countryName = getSelectedCountryName();
  status.textContent = `Cargando regiones y ciudades de ${countryName}…`;
  try {
    const response = await fetch(chrome.runtime.getURL(`src/data/locations/${countryCode}.json.gz`));
    if (!response.ok || !response.body) {
      throw new Error(`No se pudo cargar el catálogo postal de ${countryName} (${response.status}).`);
    }
    if (!("DecompressionStream" in window)) {
      throw new Error("Este navegador no puede descomprimir el catálogo postal local.");
    }
    const decoded = response.body.pipeThrough(new DecompressionStream("gzip"));
    const rows = await new Response(decoded).json();
    if (!Array.isArray(rows) || (rows.length > 0 && (!Array.isArray(rows[0]) || rows[0].length < 3))) {
      throw new Error(`El catálogo postal de ${countryName} tiene un formato no válido.`);
    }
    if (document.getElementById("countrySelect").value !== countryCode) return;
    const regionMap = new Map();
    rows.forEach(([postalCode, place, state]) => {
      const regionName = String(state || "").trim();
      const placeName = String(place || "").trim();
      if (!regionName || !placeName) return;
      if (!regionMap.has(regionName)) regionMap.set(regionName, new Map());
      const places = regionMap.get(regionName);
      if (!places.has(placeName)) places.set(placeName, new Set());
      if (postalCode) places.get(placeName).add(String(postalCode));
    });
    const collator = new Intl.Collator("es", { sensitivity: "base" });
    locationRegions = Array.from(regionMap, ([name, places]) => ({
      name,
      cities: Array.from(places, ([place, postalCodes]) => ({
        name: place,
        postalCodes: Array.from(postalCodes),
        searchText: normalizeSearchText(`${place} ${Array.from(postalCodes).join(" ")}`)
      })).sort((a, b) => collator.compare(a.name, b.name))
    })).sort((a, b) => collator.compare(a.name, b.name));
    loadedCountryCode = countryCode;
    search.disabled = false;
    search.placeholder = "Filtra por nombre o código postal";
    const selectAllButton = document.getElementById("selectAllRegionsBtn");
    selectAllButton.disabled = locationRegions.length === 0;
    selectAllButton.textContent = `Seleccionar todas las regiones (${locationRegions.length.toLocaleString("es")})`;
    status.textContent =
      `${locationRegions.length.toLocaleString("es")} regiones · ` +
      `${locationRegions.reduce((total, region) => total + region.cities.length, 0).toLocaleString("es")} ciudades. ` +
      "Selecciona una región completa o expándela para elegir ciudades.";
    renderLocationPicker();
  } catch (error) {
    if (document.getElementById("countrySelect").value !== countryCode) return;
    status.textContent = `${error.message} Vuelve a elegir el país para intentarlo otra vez.`;
    status.classList.add("location-error");
    console.error("[Maps Scraper] No se pudieron cargar las ubicaciones:", error);
  }
}

function renderLocationResults() {
  const rawQuery = document.getElementById("locationSearch").value.trim();
  const query = normalizeSearchText(rawQuery);
  const results = document.getElementById("locationResults");
  const status = document.getElementById("locationStatus");
  results.replaceChildren();
  if (!loadedCountryCode) {
    results.hidden = true;
    return;
  }
  if (query.length === 1) {
    results.hidden = true;
    status.textContent = "Escribe al menos 2 caracteres para filtrar regiones y ciudades.";
    return;
  }

  let matchingCityCount = 0;
  let displayedCityCount = 0;
  visibleLocationRegions = locationRegions.filter((region) => {
    if (!query) return true;
    const regionMatches = normalizeSearchText(region.name).includes(query);
    const matchingCities = region.cities.filter((city) => matchesLocationSearch(city, query));
    matchingCityCount += matchingCities.length;
    return regionMatches || matchingCities.length > 0;
  });
  visibleLocationRegions.slice(0, MAX_PICKER_RESULTS).forEach((region) => {
    const regionKey = getRegionKey(region.name, loadedCountryCode);
    const selectedRegion = selectedLocations.has(regionKey);
    const selectedCityCount = region.cities.filter((city) =>
      selectedLocations.has(getCityKey(city.name, region.name, loadedCountryCode))
    ).length;
    const regionRow = document.createElement("div");
    regionRow.className = "location-region";

    const header = document.createElement("div");
    header.className = "location-region-header";
    const expanded = expandedRegions.has(region.name);
    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "location-expand";
    expand.dataset.expandRegion = region.name;
    expand.setAttribute("aria-expanded", String(expanded));
    expand.setAttribute("aria-label", `${expanded ? "Ocultar" : "Mostrar"} ciudades de ${region.name}`);
    expand.textContent = expanded ? "−" : "+";

    const regionLabel = document.createElement("label");
    regionLabel.className = "location-option location-region-option";
    const regionCheckbox = document.createElement("input");
    regionCheckbox.type = "checkbox";
    regionCheckbox.dataset.region = region.name;
    regionCheckbox.checked = selectedRegion;
    regionCheckbox.indeterminate = !selectedRegion && selectedCityCount > 0;
    const regionName = document.createElement("span");
    regionName.textContent = region.name;
    const regionCount = document.createElement("small");
    regionCount.textContent = `${region.cities.length.toLocaleString("es")} ciudades`;
    regionLabel.append(regionCheckbox, regionName, regionCount);
    header.append(expand, regionLabel);
    regionRow.append(header);

    const regionMatches = query && normalizeSearchText(region.name).includes(query);
    const matchingCities = query ? region.cities.filter((city) => matchesLocationSearch(city, query)) : [];
    const shouldShowCities = expanded || matchingCities.length > 0;
    if (shouldShowCities) {
      const cities = document.createElement("div");
      cities.className = "location-cities";
      const cityMatches = query ? matchingCities : region.cities;
      const maxCities = query ? MAX_LOCATION_SEARCH_CITIES_PER_REGION : MAX_PICKER_RESULTS;
      const citiesToDisplay = cityMatches.slice(0, Math.min(maxCities, MAX_PICKER_RESULTS - displayedCityCount));
      citiesToDisplay.forEach((city) => {
        const cityKey = getCityKey(city.name, region.name, loadedCountryCode);
        const cityLabel = document.createElement("label");
        cityLabel.className = "location-option location-city-option";
        if (selectedRegion) cityLabel.classList.add("location-inherited");
        const cityCheckbox = document.createElement("input");
        cityCheckbox.type = "checkbox";
        cityCheckbox.dataset.city = city.name;
        cityCheckbox.dataset.region = region.name;
        cityCheckbox.dataset.locationKey = cityKey;
        cityCheckbox.checked = selectedRegion || selectedLocations.has(cityKey);
        cityCheckbox.disabled = selectedRegion;
        const cityName = document.createElement("span");
        cityName.textContent = city.name;
        const cityDetails = document.createElement("small");
        cityDetails.textContent = `${city.postalCodes.length.toLocaleString("es")} códigos postales`;
        cityLabel.append(cityCheckbox, cityName, cityDetails);
        cities.append(cityLabel);
      });
      displayedCityCount += citiesToDisplay.length;
      if (cityMatches.length > citiesToDisplay.length) {
        const more = document.createElement("p");
        more.className = "picker-empty";
        more.textContent =
          `Mostrando ${citiesToDisplay.length.toLocaleString("es")} de ${cityMatches.length.toLocaleString("es")} ciudades. ` +
          "Escribe más o contrae otra región para ver más.";
        cities.append(more);
      }
      if (selectedRegion) {
        const note = document.createElement("p");
        note.className = "location-scope-note";
        note.textContent = "Las ciudades están incluidas en la búsqueda de esta región.";
        cities.prepend(note);
      }
      if (query && regionMatches && cityMatches.length === 0) {
        const note = document.createElement("p");
        note.className = "picker-empty";
        note.textContent = "No hay ciudades con ese nombre en esta región.";
        cities.append(note);
      }
      regionRow.append(cities);
    }
    results.append(regionRow);
  });

  results.hidden = visibleLocationRegions.length === 0;
  status.textContent = query
    ? matchingCityCount
      ? `${matchingCityCount.toLocaleString("es")} ciudades coinciden. Selecciona una ciudad o una región completa.`
      : visibleLocationRegions.length
        ? `${visibleLocationRegions.length.toLocaleString("es")} regiones coinciden.`
        : "No encontramos coincidencias. Prueba otra búsqueda o escribe una ubicación propia."
    : `${locationRegions.length.toLocaleString("es")} regiones disponibles. Expande una para elegir ciudades.`;
  if (visibleLocationRegions.length > MAX_PICKER_RESULTS) {
    status.textContent += ` Mostrando las primeras ${MAX_PICKER_RESULTS}; filtra para afinar.`;
  }
}

function matchesLocationSearch(city, query) {
  return city.searchText.includes(query);
}

function getRegionKey(region, countryCode) {
  return JSON.stringify(["region", countryCode, region]);
}

function getCityKey(city, region, countryCode) {
  return JSON.stringify(["city", countryCode, region, city]);
}

function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es");
}

function uniqueLocationParts(parts) {
  return Array.from(new Set(parts.filter(Boolean)));
}

function onLocationSelectionChange(event) {
  const checkbox = event.target;
  if (!(checkbox instanceof HTMLInputElement)) return;
  if (checkbox.dataset.city && checkbox.dataset.region) {
    toggleCitySelection(checkbox.dataset.city, checkbox.dataset.region);
    renderLocationPicker({ type: "city", value: checkbox.dataset.locationKey });
  } else if (checkbox.dataset.region) {
    toggleRegionSelection(checkbox.dataset.region);
    renderLocationPicker({ type: "region", value: checkbox.dataset.region });
  }
}

function toggleRegionSelection(regionName) {
  const key = getRegionKey(regionName, loadedCountryCode);
  if (selectedLocations.has(key)) {
    selectedLocations.delete(key);
    return;
  }
  const region = locationRegions.find((item) => item.name === regionName);
  if (region) selectLocationRegion(region);
}

function selectLocationRegion(region) {
  const key = getRegionKey(region.name, loadedCountryCode);
  for (const [locationKey, location] of selectedLocations) {
    if (location.countryCode === loadedCountryCode && location.state === region.name) {
      selectedLocations.delete(locationKey);
    }
  }
  const countryName = getSelectedCountryName();
  selectedLocations.set(key, {
    level: "region",
    state: region.name,
    countryCode: loadedCountryCode,
    countryName
  });
}

function toggleCitySelection(cityName, regionName) {
  const regionKey = getRegionKey(regionName, loadedCountryCode);
  if (selectedLocations.has(regionKey)) return;
  const key = getCityKey(cityName, regionName, loadedCountryCode);
  if (selectedLocations.has(key)) selectedLocations.delete(key);
  else {
    const countryName = getSelectedCountryName();
    selectedLocations.set(key, {
      level: "city",
      place: cityName,
      state: regionName,
      countryCode: loadedCountryCode,
      countryName
    });
  }
}

function renderLocationPicker(focusTarget = null) {
  renderLocationResults();
  renderSelectedLocations();
  document.getElementById("selectedLocationCount").textContent =
    `${selectedLocations.size.toLocaleString("es")} ${selectedLocations.size === 1 ? "ubicación" : "ubicaciones"}`;
  document.getElementById("clearLocationsBtn").disabled = selectedLocations.size === 0;
  if (focusTarget) {
    const input = Array.from(document.querySelectorAll("#locationResults input[data-region], #locationResults input[data-city]"))
      .find((item) => focusTarget.type === "region"
        ? item.dataset.region === focusTarget.value && !item.dataset.city
        : item.dataset.locationKey === focusTarget.value);
    input?.focus();
  }
  updateQuerySummary();
}

function renderSelectedLocations() {
  const container = document.getElementById("selectedLocations");
  container.replaceChildren();
  const locations = Array.from(selectedLocations);
  locations.slice(0, 12).forEach(([key, location]) => {
    const chip = document.createElement("div");
    chip.className = "selected-location";
    const name = document.createElement("span");
    name.textContent = uniqueLocationParts([
      location.state,
      location.level === "city" ? location.place : "",
      location.countryName
    ]).join(", ");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.dataset.removeLocation = key;
    remove.setAttribute("aria-label", `Quitar ${name.textContent}`);
    remove.textContent = "Quitar";
    chip.append(name, remove);
    container.append(chip);
  });
  if (locations.length > 12) {
    const overflow = document.createElement("span");
    overflow.className = "selected-location-overflow";
    overflow.textContent = `+${(locations.length - 12).toLocaleString("es")} más`;
    container.append(overflow);
  }
}

function updateCustomLocations() {
  const enabled = document.getElementById("customLocationsEnabled").checked;
  document.getElementById("customLocationsFields").hidden = !enabled;
  document.getElementById("locationsInput").disabled = !enabled || isScrapingActive;
  updateQuerySummary();
}

function getSearchTerms() {
  if (getQueryMode() === "category") return Array.from(selectedCategories);
  return document.getElementById("termsInput").value
    .split(/\r?\n/)
    .map((term) => term.trim())
    .filter(Boolean);
}

function getSearchLocations() {
  const catalogLocations = Array.from(selectedLocations.values()).map((location) =>
    uniqueLocationParts([
      location.level === "city" ? location.place : "",
      location.state,
      location.countryName
    ]).join(", ")
  );
  const customLocations = document.getElementById("customLocationsEnabled").checked
    ? document.getElementById("locationsInput").value
      .split(/\r?\n/)
      .map((location) => location.trim())
      .filter(Boolean)
    : [];
  return Array.from(new Set([...catalogLocations, ...customLocations]));
}

function getQueryPlan() {
  const terms = getSearchTerms();
  const locations = getSearchLocations();
  const exact = document.getElementById("exactMatchInput").checked;

  return terms.flatMap((term) => (locations.length ? locations : [""]).map((location) => {
    const searchTerm = exact ? `"${term.replace(/"/g, "")}"` : term;
    return {
      query: [searchTerm, location].filter(Boolean).join(" "),
      term,
      location
    };
  }));
}

function updateQuerySummary() {
  const summary = document.getElementById("querySummary");
  if (!summary) return;

  const terms = getSearchTerms();
  const locations = getSearchLocations();
  if (!terms.length) {
    summary.textContent = getQueryMode() === "category"
      ? "Selecciona una o más categorías, o cambia a consulta directa."
      : "Añade al menos una consulta para ver el plan.";
    return;
  }

  const exact = document.getElementById("exactMatchInput").checked;
  const firstTerm = exact ? `"${terms[0].replace(/"/g, "")}"` : terms[0];
  const preview = [firstTerm, locations[0]].filter(Boolean).join(" ");
  const total = terms.length * Math.max(locations.length, 1);
  const termLabel = terms.length === 1 ? "término" : "términos";
  const locationSummary = locations.length
    ? `${terms.length.toLocaleString("es")} ${termLabel} × ${locations.length.toLocaleString("es")} ${locations.length === 1 ? "ubicación" : "ubicaciones"}`
    : `${terms.length.toLocaleString("es")} ${termLabel} sin ubicación específica`;
  summary.textContent = `${total.toLocaleString("es")} ${total === 1 ? "búsqueda" : "búsquedas"} en secuencia · ${locationSummary}. Primera: ${preview}`;
}

function updateLimitControl() {
  const allResults = document.getElementById("allResultsInput").checked;
  document.getElementById("maxResultsInput").disabled = allResults || isScrapingActive;
}

function updateStartAvailability() {
  const startBtn = document.getElementById("startBtn");
  startBtn.disabled = isScrapingActive;
}

function getScrapeOptions() {
  const allResults = document.getElementById("allResultsInput").checked;
  const maxResults = allResults
    ? 0
    : Number(document.getElementById("maxResultsInput").value);

  if (!allResults && (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 5000)) {
    showWarning("El límite debe estar entre 1 y 5000 resultados, o puedes elegir «Sin límite».");
    return null;
  }

  return {
    delay: Number.parseInt(document.getElementById("delayInput").value, 10) * 1000,
    maxResults,
    extractWebResults: document.getElementById("webResultsInput").checked,
    websiteStatus: document.getElementById("websiteStatusInput").checked,
    publicContacts: document.getElementById("publicContactsInput").checked
  };
}

/* ── Prospectos (mismo índice por id que el dashboard) ─────────────────────
   La marca vive en `localStorage["mapsScraper.profiles"]`, con el mismo id
   estable que usa el dashboard (`place:`/`ftid:`/`cid:` de la URL de Maps). El
   archivo JSON es el canal para mover marcas, bajas y fichas de Chamber entre
   la extensión y el dashboard. */

/** Id cacheado por registro: derivarlo parsea una URL y esto corre por celda. */
function profileId(record) {
  if (!record || typeof record !== "object") return "";
  let id = profileIdCache.get(record);
  if (id === undefined) {
    id = stableProfileId(record);
    profileIdCache.set(record, id);
  }
  return id;
}

function reloadProspects() {
  profileStore = readProfiles();
  return profileStore;
}

function isProspect(record) {
  const id = profileId(record);
  return Boolean(id) && isProspectEntry(profileStore[id]);
}

function prospectRecords() {
  return scrapedData.filter(isProspect);
}

/** Filas visibles en la grilla: todo o solo los prospectos. */
function visibleRecords() {
  return prospectsFilter ? prospectRecords() : scrapedData;
}

/**
 * Recarga la grilla con las filas visibles. Lo usamos al importar, al cambiar
 * el filtro y cuando el conjunto de datos cambia por completo; perder la
 * selección es correcto porque las filas ya no son las mismas.
 */
function refreshGrid() {
  if (!hot) return;
  hot.loadData(visibleRecords());
  hot.render();
  selectedRecordIdentity = null;
  selectedRecord = null;
  refreshProspectUi();
}

/** Botones, contador y nota del filtro según el estado de la marca. */
function refreshProspectUi() {
  const count = prospectRecords().length;
  const countLabel = document.getElementById("prospectCount");
  if (countLabel) countLabel.textContent = String(count);

  const filterBtn = document.getElementById("prospectsFilterBtn");
  if (filterBtn) {
    filterBtn.classList.toggle("is-active", prospectsFilter);
    filterBtn.setAttribute("aria-pressed", String(prospectsFilter));
    filterBtn.title = prospectsFilter
      ? "Mostrando solo prospectos: click para ver todos los locales"
      : "Muestra solo los locales marcados como prospecto";
  }

  const marked = Boolean(selectedRecord) && isProspect(selectedRecord);
  const prospectBtn = document.getElementById("prospectBtn");
  if (prospectBtn) {
    prospectBtn.disabled = !selectedRecord;
    prospectBtn.textContent = marked ? "◆ Quitar prospecto" : "◆ Marcar prospecto";
    prospectBtn.classList.toggle("is-active", marked);
  }

  const reviewBtn = document.getElementById("reviewChamberBtn");
  if (reviewBtn) reviewBtn.disabled = !selectedRecordIdentity;

  const note = document.getElementById("gridNote");
  if (!note) return;
  if (prospectsFilter) {
    note.hidden = false;
    note.textContent = count
      ? `Vista filtrada: ${count} de ${scrapedData.length} locales son prospectos.`
      : "Todavía no hay locales marcados como prospecto.";
  } else if (importNote) {
    note.hidden = false;
    note.textContent = importNote;
  } else {
    note.hidden = true;
  }
}

function toggleSelectedProspect() {
  if (!selectedRecord) return;
  const mark = !isProspect(selectedRecord);
  if (!toggleProspect(selectedRecord, mark)) {
    const note = document.getElementById("gridNote");
    if (note) {
      note.hidden = false;
      note.textContent = "No se pudo guardar la marca: el almacenamiento del navegador está lleno.";
    }
    return;
  }
  reloadProspects();
  importNote = "";
  // Handsontable 0.31.1 cachea el meta de la celda y su renderer solo agrega
  // clases: un `render()` pelado deja la barra ámbar pegada. Se reescribe el
  // `className` de la fila y se renderiza, sin perder la selección.
  const idx = hot ? hot.getSourceData().indexOf(selectedRecord) : -1;
  if (idx >= 0) {
    hot.setCellMeta(idx, 0, "className", isProspect(selectedRecord) ? "is-prospect" : "");
    hot.render();
    refreshProspectUi();
  } else {
    refreshGrid();   // ya no está en la vista: recargar la saca de la grilla
  }
}

function toggleProspectsFilter() {
  prospectsFilter = !prospectsFilter;
  importNote = "";
  reloadProspects();
  refreshGrid();
}

/**
 * Carga un export JSON en la sesión: reemplaza los locales del background y
 * adopta las marcas `prospect: true` del archivo; después marca los locales
 * sin sitio web, igual que el dashboard.
 */
function handleLoadJsonFile(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = "";   // permite volver a elegir el mismo archivo
  if (!file) return;
  // El archivo se manda entero al background por mensaje; un tope evita un
  // envío de decenas de MB que puede cortarse sin error claro.
  if (file.size > 20 * 1024 * 1024) {
    showWarning("El archivo supera 20 MB. Dividí el export antes de cargarlo.");
    return;
  }

  const reader = new FileReader();
  reader.onerror = () => showWarning("No se pudo leer el archivo.");
  reader.onload = () => {
    let payload;
    try {
      payload = JSON.parse(String(reader.result));
    } catch (error) {
      showWarning("El archivo no es JSON válido.");
      return;
    }
    const records = Array.isArray(payload)
      ? payload
      : Array.isArray(payload && payload.results) ? payload.results : null;
    if (!records) {
      showWarning("El JSON no tiene el formato de un export de Maps Scraper.");
      return;
    }
    if (!records.length) {
      showWarning("El archivo no tiene locales.");
      return;
    }
    // La confirmación va ANTES de tocar el store: cancelar no debe dejar marcas
    // ni bajas adoptadas de un archivo que el usuario decidió no cargar.
    if (scrapedData.length && !window.confirm(
      `Se reemplazan los ${scrapedData.length} locales de esta sesión por los ${records.length} del archivo "${file.name}". ¿Seguir?`
    )) {
      return;
    }
    // El background sanea y reemplaza la sesión primero. Las marcas y bajas del
    // archivo se adoptan recién cuando el reemplazo fue aceptado: si rechaza
    // (scraping activo, lote enorme, storage lleno), el store no cambia.
    chrome.runtime.sendMessage({ action: "importScrapedData", records }, (response) => {
      if (chrome.runtime.lastError) {
        showWarning(`No se pudo cargar el archivo: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (!response || response.status !== "imported") {
        showWarning(response?.error || "No se pudo cargar el archivo.");
        return;
      }
      // Pipeline compartido con el dashboard: migra los stores viejos, adopta el
      // índice `profiles` del archivo, adopta las marcas y marca los locales sin
      // web.
      const prepared = prepareImportedRecords(payload, { persist: true });
      if (!prepared) {
        showWarning("El JSON no tiene el formato de un export de Maps Scraper.");
        return;
      }
      loadScrapedState(() => {
        reloadProspects();
        refreshGrid();
        // La nota dice cuántos hay sin web y cuántos quedaron marcados: si esos
        // dos números no coinciden, el motivo (baja manual) se ve en el texto.
        const stats = prospectStats(scrapedData);
        const parts = [`Cargados ${pluralCount(response.count, "local", "locales")}`];
        if (response.skipped) {
          parts.push(pluralCount(response.skipped, "fila descartada", "filas descartadas"));
        }
        parts.push(pluralCount(stats.withoutWebsite, "sin web", "sin web"));
        parts.push(pluralCount(stats.markedTotal, "prospecto", "prospectos"));
        if (stats.skipped) {
          parts.push(pluralCount(stats.skipped, "respetado por baja manual", "respetados por baja manual"));
        }
        const fromFile = Math.max(0, prepared.adopted) + Math.max(0, prepared.indexAdopted);
        if (fromFile > 0) parts.push(pluralCount(fromFile, "perfil del archivo", "perfiles del archivo"));
        if (prepared.blocked > 0) {
          parts.push(pluralCount(prepared.blocked, "conserva tu decisión local (el archivo es anterior)", "conservan tu decisión local (el archivo es anterior)"));
        }
        if (prepared.storageFailed) parts.push("no se pudieron guardar algunas marcas");
        importNote = parts.join(" · ");
        refreshProspectUi();
        // El aviso de índice no escribible sale de `loadScrapedState` y no se
        // borra acá: es la única señal de que el puntero de Chamber quedó viejo.
        if (!chamberSyncFailed) clearWarning();
      });
    });
  };
  reader.readAsText(file, "utf-8");
}

function initHandsontable() {  try {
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
      },
      afterSelectionEnd: function (row) {
        const physicalRow = row >= 0 ? hot.toPhysicalRow(row) : -1;
        const record = physicalRow >= 0 ? hot.getSourceDataAtRow(physicalRow) : null;
        selectedRecord = record;
        selectedRecordIdentity = record?.name && record?.mapsUrl
          ? { name: record.name, mapsUrl: record.mapsUrl }
          : null;
        document.getElementById("reviewChamberBtn").disabled = !selectedRecordIdentity;
        refreshProspectUi();
      },
      // Marca visual de prospecto en la primera celda (el feed de la grilla).
      cells: (row, col) => {
        const source = hot ? hot.getSourceDataAtRow(row) : null;
        return col === 0 && isProspect(source) ? { className: "is-prospect" } : {};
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
    loadScrapedState();
    if (!tabs || !tabs[0]) {
      showWarning("No se encontró una pestaña activa. Puedes crear un lote de búsquedas.");
      return;
    }
    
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

  });
}

function loadScrapedState(onDone) {
  chrome.runtime.sendMessage({ action: "getScrapedState" }, (response) => {
    if (chrome.runtime.lastError) {
      showWarning(`No se pudo recuperar el estado: ${chrome.runtime.lastError.message}`);
      if (typeof onDone === "function") onDone();
      return;
    }
    if (!response) {
      if (typeof onDone === "function") onDone();
      return;
    }

    scrapedData = response.scrapedData || [];
    // La ficha de Chamber guardada por el background se aprende acá: el índice
    // por perfil queda al día aunque el popup se haya cerrado durante la captura.
    chamberSyncFailed = syncChamberPointers(scrapedData) === -1;
    if (chamberSyncFailed) {
      showWarning("No se pudo actualizar el índice de perfiles (almacenamiento lleno): las revisiones de Chamber guardadas no se van a ver desde el dashboard al exportar.");
    }
    isBatchScraping = Boolean(response.batch);
    if (response.batch) {
      document.querySelector('input[name="searchMode"][value="batch"]').checked = true;
      updateSearchMode();
    }
    updateScrapingState(response.isScraping);
    if (response.batch) {
      const badge = document.getElementById("statusBadge");
      badge.textContent = `Lote ${response.batch.index + 1}/${response.batch.total}`;
      badge.className = "status-badge scraping";
    }

    reloadProspects();
    refreshGrid();
    document.getElementById("scrapedCount").textContent = scrapedData.length;
    const hasRows = scrapedData.length > 0;
    document.getElementById("csvBtn").disabled = !hasRows;
    document.getElementById("xlsxBtn").disabled = !hasRows;
    document.getElementById("jsonBtn").disabled = !hasRows;

    if (typeof onDone === "function") onDone();
  });
}

function isGoogleUrl(url) {
  if (!url) return false;
  return url.includes("google.com") || url.includes("google.es") || url.includes("google.co");
}

function showWarning(msg) {
  const statusBadge = document.getElementById("statusBadge");
  const errorMessage = document.getElementById("runError");
  errorMessage.textContent = msg;
  errorMessage.hidden = false;
  statusBadge.textContent = "Error";
  statusBadge.className = "status-badge error";
  statusBadge.title = msg;
  
  console.warn(msg);
}

function openChamberReview() {
  if (!selectedRecordIdentity) return;
  const search = new URLSearchParams(selectedRecordIdentity);
  chrome.tabs.create({ url: `${chrome.runtime.getURL("src/popup/chamber-review.html")}?${search}` }, () => {
    if (chrome.runtime.lastError) {
      showWarning(`No se pudo abrir la revisión: ${chrome.runtime.lastError.message}`);
    }
  });
}

function clearWarning() {
  const errorMessage = document.getElementById("runError");
  errorMessage.textContent = "";
  errorMessage.hidden = true;
  const statusBadge = document.getElementById("statusBadge");
  if (statusBadge.classList.contains("error")) {
    statusBadge.textContent = "Idle";
    statusBadge.className = "status-badge";
  }
  statusBadge.removeAttribute("title");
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
  const options = getScrapeOptions();
  if (!options) return;
  if (!chamberSyncFailed) clearWarning();

  if (getSearchMode() === "batch") {
    const queries = getQueryPlan();
    if (!queries.length) {
      showWarning("Añade al menos una consulta o categoría para iniciar el lote.");
      return;
    }

    isBatchScraping = true;
    updateScrapingState(true);
    chrome.runtime.sendMessage({ action: "startScrapeBatch", queries, options }, (response) => {
      if (chrome.runtime.lastError) {
        isBatchScraping = false;
        updateScrapingState(false);
        showWarning(`No se pudo iniciar el lote: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (!response || response.status !== "started") {
        isBatchScraping = false;
        updateScrapingState(false);
        showWarning(response?.error || "No se pudo iniciar el lote.");
        return;
      }
      chrome.runtime.sendMessage({ action: "updateBadge", text: "ON", color: "#a855f7" });
    });
    return;
  }

  if (!activeTabId) {
    showWarning("No hay una pestaña abierta con resultados de Google.");
    return;
  }
  if (!isGoogleUrl(activeTabUrl)) {
    showWarning("Abre primero Google Maps o resultados locales de Google, o selecciona «Crear búsquedas por lote».");
    return;
  }

  chrome.tabs.sendMessage(activeTabId, {
    action: "startScraping",
    delay: options.delay,
    options
  }, (response) => {
    if (chrome.runtime.lastError) {
      showWarning("No se pudo iniciar. Recarga la página de Google Maps e inténtalo de nuevo.");
      return;
    }

    if (response && response.status === "started") {
      updateScrapingState(true);
      chrome.runtime.sendMessage({ action: "setScrapingState", isScraping: true });
      chrome.runtime.sendMessage({ action: "updateBadge", text: "ON", color: "#a855f7" });
    } else {
      showWarning("Google no confirmó el inicio del scraper. Inténtalo de nuevo.");
    }
  });
}

// Detener Scraping
function stopScraping() {
  if (isBatchScraping) {
    chrome.runtime.sendMessage({ action: "stopScrapeBatch" }, (response) => {
      if (chrome.runtime.lastError) {
        showWarning(`No se pudo detener el lote: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (response?.status !== "stopped") {
        showWarning(response?.error || "No se pudo detener el lote.");
        return;
      }
      isBatchScraping = false;
      updateScrapingState(false);
      chrome.runtime.sendMessage({ action: "updateBadge", text: "" });
    });
    return;
  }
  if (!activeTabId) return;

  chrome.tabs.sendMessage(activeTabId, { action: "stopScraping" }, () => {
    if (chrome.runtime.lastError) {
      showWarning(`No se pudo detener el scraper: ${chrome.runtime.lastError.message}`);
      return;
    }
    updateScrapingState(false);
    chrome.runtime.sendMessage({ action: "setScrapingState", isScraping: false });
    chrome.runtime.sendMessage({ action: "updateBadge", text: "" });
  });
}

// Actualizar el estado visual de los botones y badge
function updateScrapingState(scraping) {
  isScrapingActive = Boolean(scraping);
  const startBtn = document.getElementById("startBtn");
  const stopBtn = document.getElementById("stopBtn");
  const statusBadge = document.getElementById("statusBadge");

  updateSearchModeAvailability();

  if (scraping) {
    statusBadge.textContent = "Scraping...";
    statusBadge.className = "status-badge scraping";
    statusBadge.removeAttribute("title");
    stopBtn.disabled = false;
  } else {
    if (!statusBadge.classList.contains("error") && !statusBadge.classList.contains("done")) {
      statusBadge.textContent = "Idle";
      statusBadge.className = "status-badge";
    }
    stopBtn.disabled = true;
  }
  startBtn.disabled = isScrapingActive;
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
      refreshGrid();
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
      refreshGrid();
    }
    return true;
  }

  if (message.action === "scrapingProgress") {
    // Sincronizar visualmente
    sendResponse({ status: "progressUpdated" });
    return true;
  }

  if (message.action === "scrapingFinished") {
    if (isBatchScraping && !message.batchComplete) {
      return true;
    }
    isBatchScraping = false;
    updateScrapingState(false);
    const badge = document.getElementById("statusBadge");
    badge.textContent = "Finalizado";
    badge.className = "status-badge done";
    chrome.runtime.sendMessage({ action: "updateBadge", text: "OK", color: "#10b981" });
    sendResponse({ status: "finishedHandled" });
    return true;
  }

  if (message.action === "batchProgress") {
    isBatchScraping = true;
    updateScrapingState(true);
    const badge = document.getElementById("statusBadge");
    badge.textContent = `Lote ${message.index}/${message.total}`;
    badge.title = message.query || "";
    return true;
  }

  if (message.action === "batchFinished") {
    isBatchScraping = false;
    updateScrapingState(false);
    const badge = document.getElementById("statusBadge");
    badge.textContent = "Lote completo";
    badge.className = "status-badge done";
    chrome.runtime.sendMessage({ action: "updateBadge", text: "OK", color: "#10b981" });
    return true;
  }

  if (message.action === "scrapingError") {
    isBatchScraping = false;
    updateScrapingState(false);
    showWarning(message.message || "El lote se detuvo por un error.");
    return true;
  }
});

// Limpiar datos recolectados
function clearData() {
  scrapedData = [];
  selectedRecordIdentity = null;
  selectedRecord = null;
  importNote = "";
  document.getElementById("reviewChamberBtn").disabled = true;
  refreshGrid();
  document.getElementById("scrapedCount").textContent = "0";
  document.getElementById("csvBtn").disabled = true;
  document.getElementById("xlsxBtn").disabled = true;
  document.getElementById("jsonBtn").disabled = true;
  
  const badge = document.getElementById("statusBadge");
  badge.textContent = "Idle";
  badge.className = "status-badge";
  
  // Limpiar el estado y datos del background script
  chrome.runtime.sendMessage({ action: "clearScrapedData" }, (response) => {
    if (chrome.runtime.lastError) {
      showWarning(`No se pudieron limpiar los resultados: ${chrome.runtime.lastError.message}`);
      loadScrapedState();
      return;
    }
    if (response?.status !== "cleared") {
      showWarning(response?.error || "No se pudieron limpiar los resultados.");
      loadScrapedState();
    }
  });
}

// Exportar como CSV usando PapaParse y solicitando ubicación al usuario
function exportCSV() {
  if (scrapedData.length === 0) return;

  const fields = columnsDef.map((column) => column.data);
  const data = scrapedData.map((record) => fields.map((field) => record[field] ?? ""));
  const csv = Papa.unparse({ fields, data });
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

// Construir el documento de export (esquema v2, consumible por agentes AI y el dashboard)
function buildExportPayload() {
  let source = "google.com/maps";
  try {
    if (activeTabUrl) source = new URL(activeTabUrl).href;
  } catch (e) { /* URL relativa inesperada: se usa el fallback */ }
  reloadProspects();
  // El mismo builder que el dashboard: cada local lleva su id estable y el
  // documento agrega `profiles` con la marca, la baja y el puntero de Chamber.
  // Así el archivo se abre en cualquiera de los dos lados sin perder nada.
  return buildExportDocument(scrapedData, {
    source: source,
    scrapedAt: new Date().toISOString(),
    generator: "maps-scraper " + chrome.runtime.getManifest().version
  });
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
