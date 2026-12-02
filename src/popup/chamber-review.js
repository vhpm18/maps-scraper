const params = new URLSearchParams(window.location.search);
const identity = {
  name: params.get("name") || "",
  mapsUrl: params.get("mapsUrl") || ""
};
const reviewForm = document.getElementById("reviewForm");
const reviewStatus = document.getElementById("reviewStatus");
const profileFields = document.getElementById("profileFields");
const profileUrl = document.getElementById("profileUrl");
const saveReviewBtn = document.getElementById("saveReviewBtn");
const formMessage = document.getElementById("formMessage");
const loadError = document.getElementById("loadError");
const chamberMatches = document.getElementById("chamberMatches");
const chamberMatchStatus = document.getElementById("chamberMatchStatus");
const chamberMatchFallback = document.getElementById("chamberMatchFallback");
const captureProfileBtn = document.getElementById("captureProfileBtn");
const captureStatus = document.getElementById("captureStatus");
const captureDetails = document.getElementById("captureDetails");
const captureReviewsBtn = document.getElementById("captureReviewsBtn");
const reviewsStatus = document.getElementById("reviewsStatus");
const reviewsPanel = document.getElementById("reviewsPanel");
const reviewsSummary = document.getElementById("reviewsSummary");
const reviewsList = document.getElementById("reviewsList");
const copyReviewsBtn = document.getElementById("copyReviewsBtn");
let isSaving = false;
let isSaved = false;
let capturedProfile = null;
let capturedKey = "";
let capturePending = false;
let captureRequestKey = "";
let capturedReviews = [];
let reviewsKey = "";
let reviewsPending = false;
let reviewsRequestKey = "";
const REVIEWS_LIMIT = 15;

document.getElementById("searchChamberBtn").addEventListener("click", searchChamber);
captureProfileBtn.addEventListener("click", startProfileCapture);
captureReviewsBtn.addEventListener("click", startReviewsCapture);
copyReviewsBtn.addEventListener("click", copyReviews);
reviewStatus.addEventListener("change", updateStatusFields);
reviewForm.addEventListener("input", () => {
  if (isSaved) formMessage.hidden = true;
  isSaved = false;
  updateSaveButton();
});
reviewForm.addEventListener("change", () => {
  if (isSaved) formMessage.hidden = true;
  isSaved = false;
  updateSaveButton();
});
reviewForm.addEventListener("submit", saveReview);
profileUrl.addEventListener("input", () => {
  profileUrl.setCustomValidity("");
  profileUrl.removeAttribute("aria-invalid");
  const current = normalizeProfileKey(profileUrl.value);
  // Una captura en vuelo se cierra si la URL ya no es la que se mandó: si no,
  // el resultado llega con otra clave y la promesa queda pendiente para siempre.
  if (capturePending && captureRequestKey && current !== captureRequestKey) {
    finishProfileCapture();
    captureStatus.classList.remove("error");
    captureStatus.textContent = "La URL cambió: volvé a capturar la ficha si corresponde.";
  }
  if (reviewsPending && reviewsRequestKey && current !== reviewsRequestKey) {
    resetReviews("La URL cambió: volvé a capturar las reseñas si corresponde.");
  }
  if (capturedKey && current !== capturedKey) {
    capturedProfile = null;
    capturedKey = "";
    captureDetails.hidden = true;
    captureDetails.replaceChildren();
    captureStatus.classList.remove("error");
    captureStatus.textContent = "La URL cambió: volvé a capturar la ficha si corresponde.";
  }
  if (reviewsKey && current !== reviewsKey) {
    resetReviews("La URL cambió: volvé a capturar las reseñas si corresponde.");
  }
});

loadRecord();

function loadRecord() {
  if (!identity.name || !identity.mapsUrl) {
    showLoadError("No se recibió la identidad del negocio. Vuelve a la tabla y selecciona una fila.");
    return;
  }

  chrome.runtime.sendMessage({ action: "getChamberReviewRecord", identity }, (response) => {
    if (chrome.runtime.lastError) {
      showLoadError(`No se pudo cargar el negocio: ${chrome.runtime.lastError.message}`);
      return;
    }
    if (!response || response.status !== "found") {
      showLoadError(response?.error || "No se pudo encontrar este negocio en la sesión actual.");
      return;
    }

    const record = response.record;
    document.getElementById("businessTitle").textContent = record.name || "Negocio sin nombre";
    document.getElementById("businessAddress").textContent = record.address || "Dirección no disponible";
    const mapsLink = document.getElementById("mapsLink");
    if (record.mapsUrl) {
      mapsLink.href = record.mapsUrl;
      mapsLink.hidden = false;
    }
    document.getElementById("searchChamberBtn").disabled = false;
    reviewStatus.value = record.chamberOfCommerceStatus || "";
    setFieldValue("profileUrl", record.chamberOfCommerceUrl);
    setFieldValue("category", record.chamberOfCommerceCategory);
    setFieldValue("description", record.chamberOfCommerceDescription);
    setFieldValue("email", record.chamberOfCommerceEmail);
    setFieldValue("phone", record.chamberOfCommercePhone);
    setFieldValue("website", record.chamberOfCommerceWebsite);
    updateStatusFields();
    updateSaveButton();
    setChamberFallback();

    const storedProfile = buildProfileFromRecord(record);
    if (storedProfile && record.chamberOfCommerceUrl) {
      capturedProfile = storedProfile;
      capturedKey = normalizeProfileKey(record.chamberOfCommerceUrl);
      renderCaptureDetails(storedProfile);
      captureStatus.textContent = "Datos de la ficha guardada. Podés volver a capturarla.";
    }

    const storedReviews = Array.isArray(record.chamberOfCommerceReviewList)
      ? record.chamberOfCommerceReviewList
      : [];
    if (storedReviews.length && record.chamberOfCommerceUrl) {
      capturedReviews = storedReviews.slice(0, REVIEWS_LIMIT);
      reviewsKey = normalizeProfileKey(record.chamberOfCommerceUrl);
      renderReviews(capturedReviews);
      reviewsStatus.classList.remove("error");
      reviewsStatus.textContent = `Reseñas guardadas: ${capturedReviews.length}. Podés volver a capturarlas.`;
    }

    if (record.chamberOfCommerceCheckedAt) {
      const checkedAt = new Date(record.chamberOfCommerceCheckedAt);
      formMessage.textContent = `Última revisión guardada: ${checkedAt.toLocaleString()}. Puedes actualizarla si encuentras información nueva.`;
      formMessage.hidden = false;
    }
  });
}

function setFieldValue(id, value) {
  document.getElementById(id).value = typeof value === "string" ? value : "";
}

function searchChamber() {
  const button = document.getElementById("searchChamberBtn");
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Buscando…";
  chamberMatches.replaceChildren();
  chamberMatchFallback.hidden = true;
  chamberMatchStatus.classList.remove("error");
  chamberMatchStatus.textContent = "Consultando Chamber of Commerce…";

  chrome.runtime.sendMessage({ action: "fetchChamberMatches", identity }, (response) => {
    button.disabled = false;
    button.textContent = originalLabel;
    if (chrome.runtime.lastError) {
      showMatchError(`No se pudo consultar Chamber: ${chrome.runtime.lastError.message}`);
      return;
    }
    if (!response) {
      showMatchError("Chamber no devolvió respuesta.");
      return;
    }
    if (response.status === "ok" && Array.isArray(response.places) && response.places.length) {
      renderChamberMatches(response.places);
      return;
    }
    if (response.status === "ok") {
      chamberMatchStatus.classList.remove("error");
      chamberMatchStatus.textContent = "No encontramos coincidencias. Probá la búsqueda manual.";
      setChamberFallback();
      return;
    }
    showMatchError(response.error || "No se pudo consultar Chamber.");
  });
}

function renderChamberMatches(places) {
  const items = places.map((place) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = place.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = place.name;

    const address = document.createElement("span");
    address.textContent = place.address || "Dirección no disponible";

    const useButton = document.createElement("button");
    useButton.type = "button";
    useButton.className = "button button-secondary match-use";
    useButton.textContent = "Usar esta URL";
    useButton.addEventListener("click", () => {
      profileUrl.value = place.url;
      profileUrl.setCustomValidity("");
      profileUrl.removeAttribute("aria-invalid");
      if (!reviewStatus.value) {
        reviewStatus.value = "Verificado";
        updateStatusFields();
      }
      isSaved = false;
      updateSaveButton();
      showMessage("URL del perfil cargada. Capturamos la ficha publicada…");
      profileUrl.scrollIntoView({ behavior: "smooth", block: "center" });
      startProfileCapture();
    });

    item.append(link, address, useButton);
    return item;
  });

  chamberMatches.replaceChildren(...items);
  chamberMatchStatus.classList.remove("error");
  chamberMatchStatus.textContent = `${places.length} coincidencia(s). Abrí la ficha para verificarla o usá «Usar esta URL» para cargarla en el formulario.`;
  setChamberFallback();
}

function showMatchError(message) {
  chamberMatches.replaceChildren();
  chamberMatchStatus.classList.add("error");
  chamberMatchStatus.textContent = message;
  setChamberFallback();
}

function setChamberFallback() {
  chamberMatchFallback.replaceChildren();
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button button-secondary match-manual";
  button.textContent = "Abrir búsqueda de Chamber manualmente";
  button.addEventListener("click", startManualChamberCapture);
  chamberMatchFallback.append(button);
  chamberMatchFallback.hidden = false;
}

let manualCapturePending = false;

function startManualChamberCapture() {
  if (manualCapturePending) return;
  manualCapturePending = true;
  setManualButtonState(true);
  document.getElementById("searchChamberBtn").disabled = true;
  chamberMatches.replaceChildren();
  chamberMatchStatus.classList.remove("error");
  chamberMatchStatus.textContent = "Abriendo Chamber. Si aparece una verificación, completala en esa pestaña: leemos la respuesta automáticamente.";

  chrome.runtime.sendMessage({ action: "chamberManualCapture", identity }, (response) => {
    if (chrome.runtime.lastError) {
      finishManualChamberCapture();
      showMatchError(`No se pudo abrir Chamber: ${chrome.runtime.lastError.message}`);
      return;
    }
    if (!response || response.status === "error") {
      finishManualChamberCapture();
      showMatchError(response?.error || "No se pudo abrir Chamber.");
    }
  });
}

function finishManualChamberCapture() {
  manualCapturePending = false;
  setManualButtonState(false);
  document.getElementById("searchChamberBtn").disabled = false;
}

function setManualButtonState(waiting) {
  const button = chamberMatchFallback.querySelector(".match-manual");
  if (!button) return;
  button.disabled = waiting;
  button.textContent = waiting
    ? "Esperando a Chamber…"
    : "Abrir búsqueda de Chamber manualmente";
}

chrome.runtime.onMessage.addListener((message) => {
  if (!message) return;

  if (message.action === "chamberProfileResult") {
    const target = message.identity || {};
    if (target.name !== identity.name || target.mapsUrl !== identity.mapsUrl) return;
    if (message.key !== captureRequestKey) return;

    finishProfileCapture();
    if (message.status === "ok" && message.profile) {
      applyCapturedProfile(message.profile);
      return;
    }
    captureStatus.classList.add("error");
    captureStatus.textContent = message.error || "No se pudo leer la ficha del perfil.";
    return;
  }

  if (message.action === "chamberReviewsProgress") {
    const target = message.identity || {};
    if (target.name !== identity.name || target.mapsUrl !== identity.mapsUrl) return;
    if (message.key !== reviewsRequestKey) return;

    reviewsStatus.classList.remove("error");
    reviewsStatus.textContent = message.phase === "parse"
      ? `Leyendo ${message.count || 0} reseñas visibles…`
      : `Cargando hasta ${message.limit || REVIEWS_LIMIT} reseñas desde Chamber…`;
    return;
  }

  if (message.action === "chamberReviewsResult") {
    const target = message.identity || {};
    if (target.name !== identity.name || target.mapsUrl !== identity.mapsUrl) return;
    if (message.key !== reviewsRequestKey) return;

    finishReviewsCapture();
    if (message.status === "ok" && Array.isArray(message.reviews)) {
      reviewsKey = normalizeProfileKey(profileUrl.value);
      applyReviews(message.reviews);
      return;
    }
    reviewsStatus.classList.add("error");
    reviewsStatus.textContent = message.error || "No se pudieron leer las reseñas del perfil.";
    return;
  }

  if (message.action !== "chamberManualResult") return;
  const target = message.identity || {};
  if (target.name !== identity.name || target.mapsUrl !== identity.mapsUrl) return;

  finishManualChamberCapture();

  if (message.status === "ok" && Array.isArray(message.places) && message.places.length) {
    renderChamberMatches(message.places);
    return;
  }
  if (message.status === "ok") {
    chamberMatchStatus.classList.remove("error");
    chamberMatchStatus.textContent = "No encontramos coincidencias en Chamber. Verificá el nombre y la ciudad.";
    setChamberFallback();
    return;
  }
  showMatchError(message.error || "No se pudieron leer los datos de Chamber.");
});

function normalizeProfileKey(value) {
  try {
    const url = new URL(String(value || "").trim());
    return `${url.origin}${url.pathname}`.toLowerCase();
  } catch {
    return "";
  }
}

function splitProfileList(value) {
  return typeof value === "string" && value.trim()
    ? value.split(";").map((item) => item.trim()).filter(Boolean)
    : [];
}

function buildProfileFromRecord(record) {
  const profile = {
    address: record.chamberOfCommerceAddress || "",
    rating: record.chamberOfCommerceRating || "",
    reviews: record.chamberOfCommerceReviews || "",
    hours: record.chamberOfCommerceHours || "",
    employees: record.chamberOfCommerceEmployees || "",
    services: splitProfileList(record.chamberOfCommerceServices),
    categories: splitProfileList(record.chamberOfCommerceCategories),
    payment: splitProfileList(record.chamberOfCommercePayment),
    header: record.chamberOfCommerceHeader || "",
    headerDetail: record.chamberOfCommerceHeaderDetail || "",
    similar: Array.isArray(record.chamberOfCommerceSimilarList)
      ? record.chamberOfCommerceSimilarList
      : []
  };
  const hasData = profile.address || profile.rating || profile.reviews || profile.hours ||
    profile.employees || profile.services.length || profile.categories.length ||
    profile.payment.length || profile.header || profile.headerDetail ||
    profile.similar.length;
  return hasData ? profile : null;
}

function startProfileCapture() {
  if (capturePending) return;
  const url = profileUrl.value.trim();
  if (!isValidChamberUrl(url)) {
    captureStatus.classList.add("error");
    captureStatus.textContent = "Cargá primero la URL del perfil de Chamber.";
    return;
  }

  capturePending = true;
  captureRequestKey = normalizeProfileKey(url);
  captureProfileBtn.disabled = true;
  captureStatus.classList.remove("error");
  captureStatus.textContent = "Leyendo la ficha del perfil…";

  chrome.runtime.sendMessage({ action: "chamberProfileCapture", identity, profileUrl: url }, (response) => {
    if (chrome.runtime.lastError) {
      finishProfileCapture();
      captureStatus.classList.add("error");
      captureStatus.textContent = `No se pudo leer la ficha: ${chrome.runtime.lastError.message}`;
      return;
    }
    if (!response || response.status === "error") {
      finishProfileCapture();
      captureStatus.classList.add("error");
      captureStatus.textContent = response?.error || "No se pudo leer la ficha del perfil.";
    }
  });
}

function finishProfileCapture() {
  capturePending = false;
  captureRequestKey = "";
  captureProfileBtn.disabled = false;
}

function startReviewsCapture() {
  if (reviewsPending) return;
  const url = profileUrl.value.trim();
  if (!isValidChamberUrl(url)) {
    reviewsStatus.classList.add("error");
    reviewsStatus.textContent = "Cargá primero la URL del perfil de Chamber.";
    return;
  }

  reviewsPending = true;
  reviewsRequestKey = normalizeProfileKey(url);
  captureReviewsBtn.disabled = true;
  reviewsStatus.classList.remove("error");
  reviewsStatus.textContent = `Abriendo el perfil para cargar hasta ${REVIEWS_LIMIT} reseñas…`;

  chrome.runtime.sendMessage({ action: "chamberReviewsCapture", identity, profileUrl: url }, (response) => {
    if (chrome.runtime.lastError) {
      finishReviewsCapture();
      reviewsStatus.classList.add("error");
      reviewsStatus.textContent = `No se pudieron leer las reseñas: ${chrome.runtime.lastError.message}`;
      return;
    }
    if (!response || response.status === "error") {
      finishReviewsCapture();
      reviewsStatus.classList.add("error");
      reviewsStatus.textContent = response?.error || "No se pudieron leer las reseñas del perfil.";
    }
  });
}

function finishReviewsCapture() {
  reviewsPending = false;
  reviewsRequestKey = "";
  captureReviewsBtn.disabled = false;
}

function resetReviews(message) {
  capturedReviews = [];
  reviewsKey = "";
  finishReviewsCapture();
  reviewsPanel.hidden = true;
  reviewsList.replaceChildren();
  reviewsStatus.classList.remove("error");
  reviewsStatus.textContent = message || "Aún no leímos las reseñas.";
}

function applyReviews(reviews) {
  capturedReviews = reviews.slice(0, REVIEWS_LIMIT);
  renderReviews(capturedReviews);
  reviewsStatus.classList.remove("error");
  reviewsStatus.textContent = capturedReviews.length
    ? `Se capturaron ${capturedReviews.length} reseñas. Se guardan junto con la revisión.`
    : "Chamber no mostró reseñas visibles en el perfil.";
  isSaved = false;
  updateSaveButton();
}

function renderReviews(reviews) {
  const cards = reviews.slice(0, REVIEWS_LIMIT).map((review) => {
    const item = document.createElement("li");
    item.className = "review-card";

    const meta = document.createElement("div");
    meta.className = "review-meta";
    const author = document.createElement("span");
    author.className = "review-author";
    author.textContent = review.author || "Anónimo";
    meta.append(author);

    if (review.rating) {
      const rating = document.createElement("span");
      rating.className = "review-rating";
      rating.textContent = `★ ${review.rating}`;
      meta.append(rating);
    }

    const details = [review.source, review.date || review.isoDate].filter(Boolean).join(" · ");
    if (details) {
      const origin = document.createElement("span");
      origin.textContent = details;
      meta.append(origin);
    }

    const text = document.createElement("p");
    text.className = "review-text";
    text.textContent = review.text || "";

    item.append(meta, text);

    if (review.response) {
      const response = document.createElement("p");
      response.className = "review-response";
      const label = document.createElement("strong");
      label.textContent = "Respuesta del negocio: ";
      response.append(label, document.createTextNode(review.response));
      item.append(response);
    }

    return item;
  });

  reviewsList.replaceChildren(...cards);
  reviewsPanel.hidden = cards.length === 0;
  reviewsSummary.replaceChildren();
  if (cards.length) {
    reviewsSummary.append(
      document.createTextNode("Guardamos las "),
      Object.assign(document.createElement("strong"), { textContent: String(cards.length) }),
      document.createTextNode(` reseñas más recientes de un máximo de ${REVIEWS_LIMIT}.`)
    );
  }
}

function reviewTextBlock(review, index) {
  const lines = [`${index + 1}. ${review.author || "Anónimo"}${review.rating ? ` — ${review.rating}/5` : ""}`];
  const origin = [review.source, review.date || review.isoDate].filter(Boolean).join(" · ");
  if (origin) lines.push(origin);
  if (review.text) lines.push(review.text);
  if (review.response) lines.push(`Respuesta del negocio: ${review.response}`);
  return lines.join("\n");
}

async function copyReviews() {
  if (!capturedReviews.length) return;
  const block = capturedReviews.map(reviewTextBlock).join("\n\n");
  try {
    await navigator.clipboard.writeText(block);
    copyReviewsBtn.textContent = "Copiado";
    setTimeout(() => { copyReviewsBtn.textContent = "Copiar reseñas"; }, 1800);
  } catch {
    reviewsStatus.classList.add("error");
    reviewsStatus.textContent = "No se pudo copiar. Seleccioná el texto manualmente.";
  }
}

function applyCapturedProfile(profile) {
  capturedProfile = profile;
  capturedKey = normalizeProfileKey(profile.sourceUrl || profileUrl.value);

  if (!reviewStatus.value) {
    reviewStatus.value = "Verificado";
    updateStatusFields();
  }

  const conflicts = [];
  const fields = [
    ["phone", "Teléfono"],
    ["email", "Email"],
    ["website", "Sitio web"],
    ["category", "Categoría"],
    ["description", "Descripción"]
  ];
  for (const [id, label] of fields) {
    const value = typeof profile[id] === "string" ? profile[id].trim() : "";
    if (!value) continue;
    const input = document.getElementById(id);
    if (!input.value.trim()) {
      input.value = value;
      continue;
    }
    if (normalizeFieldValue(input.value) !== normalizeFieldValue(value)) {
      conflicts.push({ id, label, value });
    }
  }

  isSaved = false;
  updateSaveButton();
  renderCaptureDetails(profile, conflicts);
  captureStatus.classList.remove("error");
  captureStatus.textContent = "Ficha capturada. Revisá los datos y guardá la revisión.";
}

function normalizeFieldValue(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function renderCaptureDetails(profile, conflicts = []) {
  const rows = [];

  for (const conflict of conflicts) {
    rows.push(detailRow(`${conflict.label} distinto en Chamber`, conflict.value, () => {
      document.getElementById(conflict.id).value = conflict.value;
      isSaved = false;
      updateSaveButton();
    }));
  }

  const pairs = [
    ["Dirección", profile.address],
    ["Horarios", profile.hours],
    ["Valoración", [profile.rating, profile.reviews ? `(${profile.reviews} reseñas)` : ""].filter(Boolean).join(" ")],
    ["Empleados", profile.employees],
    ["Servicios", profile.services],
    ["Categorías", profile.categories],
    ["Medios de pago", profile.payment],
    ["Encabezado del perfil", profile.header
      ? `${String(profile.header).slice(0, 600)}${String(profile.header).length > 600 ? "…" : ""}`
      : ""],
    ["Detalle del encabezado", profile.headerDetail
      ? `${String(profile.headerDetail).slice(0, 600)}${String(profile.headerDetail).length > 600 ? "…" : ""}`
      : ""],
    ["Establecimientos parecidos", (Array.isArray(profile.similar) ? profile.similar : [])
      .map((item) => {
        const meta = [
          item.rating ? `${item.rating}★` : "",
          item.reviews ? `${item.reviews} res.` : ""
        ].filter(Boolean).join(", ");
        return meta ? `${item.name} (${meta})` : String(item.name || "");
      })
      .filter(Boolean)
      .join(" · ")
      .slice(0, 900)]
  ];

  for (const [label, value] of pairs) {
    const text = Array.isArray(value) ? value.join(", ") : String(value || "");
    if (!text.trim()) continue;
    rows.push(detailRow(label, text));
  }

  captureDetails.replaceChildren(...rows);
  captureDetails.hidden = rows.length === 0;
}

function detailRow(label, value, apply) {
  const item = document.createElement("li");
  const key = document.createElement("span");
  key.className = "capture-key";
  key.textContent = label;
  const content = document.createElement("span");
  content.className = "capture-value";
  content.textContent = value;
  item.append(key, content);

  if (apply) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-secondary capture-apply";
    button.textContent = "Usar";
    button.addEventListener("click", () => {
      apply();
      button.disabled = true;
      button.textContent = "Aplicado";
    });
    item.append(button);
  }

  return item;
}

function updateStatusFields() {
  const verified = reviewStatus.value === "Verificado";
  profileFields.disabled = !verified;
  profileUrl.required = verified;
  profileUrl.setCustomValidity("");
  profileUrl.removeAttribute("aria-invalid");

  if (!verified) {
    profileFields.querySelectorAll("input, textarea").forEach((field) => {
      field.value = "";
    });
    resetReviews("Aún no leímos las reseñas.");
  }
  updateSaveButton();
}

function updateSaveButton() {
  saveReviewBtn.disabled = isSaving || isSaved || !reviewStatus.value;
}

function saveReview(event) {
  event.preventDefault();
  if (!reviewForm.reportValidity()) return;

  if (reviewStatus.value === "Verificado" && !isValidChamberUrl(profileUrl.value)) {
    profileUrl.setCustomValidity("Introduce una dirección HTTPS válida de chamberofcommerce.com.");
    profileUrl.setAttribute("aria-invalid", "true");
    profileUrl.reportValidity();
    return;
  }
  profileUrl.setCustomValidity("");
  profileUrl.removeAttribute("aria-invalid");

  isSaving = true;
  updateSaveButton();
  showMessage("Guardando revisión…");
  const formData = new FormData(reviewForm);
  const details = Object.fromEntries(formData.entries());
  details.profile = capturedProfile;
  details.reviews = capturedReviews.slice(0, REVIEWS_LIMIT);
  chrome.runtime.sendMessage({ action: "saveChamberReviewRecord", identity, details }, (response) => {
    isSaving = false;
    if (chrome.runtime.lastError) {
      showMessage(`No se pudo guardar: ${chrome.runtime.lastError.message}`, true);
      updateSaveButton();
      return;
    }
    if (!response || response.status !== "saved") {
      showMessage(response?.error || "No se pudo guardar la revisión.", true);
      updateSaveButton();
      return;
    }

    isSaved = true;
    // Puntero durable por perfil: se guarda el mismo estado/URL/fecha que quedó
    // en el registro, para que la extensión y el dashboard sepan que este
    // negocio ya se revisó aunque la ficha completa no esté en el lote.
    let pointerSaved;
    if (typeof recordChamberPointer === "function" && typeof chamberPointerOf === "function") {
      pointerSaved = recordChamberPointer(identity, chamberPointerOf(response.record));
    } else {
      pointerSaved = true;
    }
    showMessage(pointerSaved
      ? "Revisión guardada. Los campos de Chamber se conservarán separados de los datos originales de Google Maps."
      : "Revisión guardada, pero no se pudo actualizar el índice local de perfiles (almacenamiento lleno). Los campos de Chamber se conservarán separados de los datos originales de Google Maps.");
    updateSaveButton();
  });
}

function isValidChamberUrl(value) {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (host === "chamberofcommerce.com" || host.endsWith(".chamberofcommerce.com"));
  } catch {
    return false;
  }
}

function showMessage(message, isError = false) {
  formMessage.textContent = message;
  formMessage.classList.toggle("message-error", isError);
  formMessage.hidden = false;
}

function showLoadError(message) {
  loadError.textContent = message;
  loadError.hidden = false;
  document.getElementById("searchChamberBtn").disabled = true;
  saveReviewBtn.disabled = true;
}
