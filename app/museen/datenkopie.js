// ============================================================
// Museums-Landkarte: Fachlogik
// ============================================================

// --- Museumstypen ------------------------------------------------

export function getMuseumCategories() {
  return [
    { key: "archaeologie", type: "https://odta.io/voc/ArcheologyMuseum", label: "Archäologie" },
    { key: "kunst", type: "https://odta.io/voc/ArtMuseum", label: "Kunst" },
    { key: "ethnologie", type: "https://odta.io/voc/EthnologyMuseum", label: "Ethnologie" },
    { key: "geschichte", type: "https://odta.io/voc/HistoryMuseum", label: "Geschichte" },
    { key: "naturwissenschaften", type: "https://odta.io/voc/ScienceMuseum", label: "Naturwissenschaften" },
    { key: "technik", type: "https://odta.io/voc/TechnicalMuseum", label: "Technik" },
  ];
}

export function getMuseumTypes() {
  return ["https://schema.org/Museum", ...getMuseumCategories().map((category) => category.type)];
}

// Rahmen um Deutschland: Grenze für gültige Koordinaten und Startausschnitt der Karte.
export const GERMANY = { south: 47.2, west: 5.8, north: 55.1, east: 15.1 };

export function parseCoordinate(lat, lng) {
  for (const value of [lat, lng]) {
    if (!["string", "number"].includes(typeof value) || String(value).trim() === "") return null;
  }
  const y = Number(lat);
  const x = Number(lng);
  if (!Number.isFinite(y) || !Number.isFinite(x)) return null;
  if (y < GERMANY.south || y > GERMANY.north || x < GERMANY.west || x > GERMANY.east) return null;
  return { lat: y, lng: x };
}

const categoryNames = new Map(getMuseumCategories().map(({ key, label }) => [key, label]));

export function categoryLabels(museum) {
  return museum.categories.map(key => categoryNames.get(key)).filter(Boolean);
}

export function emptyDetails() {
  return { description: "", address: { street: "", postalCode: "", locality: "" }, website: "", images: [], publishers: [], licenses: [] };
}

export function getOdasAppBasePath(pathname) {
  let appPath =
    pathname === undefined
      ? typeof window !== "undefined"
        ? window.location.pathname
        : "/"
      : String(pathname || "/");

  if (!appPath.endsWith("/")) {
    const lastSlashIndex = appPath.lastIndexOf("/");
    const lastSegment = appPath.substring(lastSlashIndex + 1);
    if (lastSegment.includes(".")) {
      appPath = appPath.substring(0, lastSlashIndex + 1);
    }
  }

  return appPath.replace(/\/+$/, "");
}

export function dztError(code, message, status) {
  const error = new Error(message);
  error.code = code;
  if (status !== undefined) error.status = status;
  return error;
}

// --- Lokale Datenkopie ---------------------------------------------

function kopieError(message) {
  return dztError("FORMAT", `Die lokale Datenkopie ist ungültig: ${message}`);
}

function validateKopieMeta(doc, queryVersion) {
  if (!doc || typeof doc !== "object" || doc.schemaVersion !== 1 || !doc.meta || typeof doc.meta !== "object") {
    throw kopieError("Version oder Kopfdaten fehlen.");
  }
  if (doc.meta.queryVersion !== queryVersion || Number.isNaN(Date.parse(doc.meta.createdAt))) {
    throw kopieError("Abfrageversion oder Erstellungszeit fehlt.");
  }
}

export function validateKopieBasics(doc) {
  validateKopieMeta(doc, "basics-v1");
  const rule = Array.isArray(doc.meta.typeRule) ? [...doc.meta.typeRule].sort().join(" ") : "";
  if (rule !== [...getMuseumTypes()].sort().join(" ")) throw kopieError("Typregel stimmt nicht.");
  if (!Array.isArray(doc.items) || doc.meta.count !== doc.items.length) throw kopieError("Anzahl stimmt nicht.");
  const keys = new Set(getMuseumCategories().map((category) => category.key));
  const seen = new Set();
  return doc.items.map((item) => {
    const ok = item && typeof item.id === "string" && /^https?:\/\//.test(item.id) && !seen.has(item.id) &&
      typeof item.name === "string" && Array.isArray(item.categories) && item.categories.every((key) => keys.has(key)) &&
      (item.schemaMuseum === true || item.categories.length > 0) &&
      Array.isArray(item.regions) && Array.isArray(item.dztStates) &&
      (item.position === null || (item.position && parseCoordinate(item.position.lat, item.position.lng)));
    if (!ok) throw kopieError(`Eintrag ${item && item.id ? item.id : "ohne ID"} ist fehlerhaft oder doppelt.`);
    seen.add(item.id);
    return { ...item, locality: item.locality || "", postalCode: item.postalCode || "", state: null };
  });
}

export function validateKopieDetails(doc) {
  const legacy = doc?.meta?.queryVersion === "details-v1";
  validateKopieMeta(doc, legacy ? "details-v1" : "details-v2");
  if (!doc.items || typeof doc.items !== "object" || Array.isArray(doc.items) || doc.meta.count !== Object.keys(doc.items).length) {
    throw kopieError("Anzahl der Details stimmt nicht.");
  }
  const map = new Map();
  for (const [id, details] of Object.entries(doc.items)) {
    if (!details || !details.address || !Array.isArray(details.images) || !Array.isArray(details.publishers) || !Array.isArray(details.licenses)) {
      throw kopieError(`Details zu ${id} sind fehlerhaft.`);
    }
    if (!legacy && !details.images.every(image => image && ["url", "license", "notice", "author", "holder"].every(key => typeof image[key] === "string"))) {
      throw kopieError(`Bildangaben zu ${id} sind unvollständig.`);
    }
    // Der alten Kopie fehlen die Original-Bildnachweise. Die übrigen Details bleiben nutzbar.
    map.set(id, legacy ? { ...details, images: [] } : details);
  }
  return map;
}

export async function fetchKopieJson(file, signal) {
  let response;
  try {
    response = await fetch(`${getOdasAppBasePath()}/data/${file}`, { signal });
  } catch (error) {
    if (error && error.name === "AbortError") throw error;
    throw dztError("NETWORK", "Die lokale Datenkopie konnte nicht geladen werden.");
  }
  if (!response.ok) throw dztError("HTTP", `Die lokale Datenkopie fehlt (HTTP ${response.status}).`, response.status);
  try {
    return await response.json();
  } catch (error) {
    if (error && error.name === "AbortError") throw error;
    throw kopieError("kein gültiges JSON.");
  }
}

export async function loadKopieBasics({ signal } = {}) {
  const doc = await fetchKopieJson("museen-grunddaten.json", signal);
  return { museums: validateKopieBasics(doc), createdAt: doc.meta.createdAt };
}

// Die Detaildatei wird erst beim ersten Öffnen eines Museums geladen und dann behalten.
// Scheitert das Laden, wird es beim nächsten Öffnen erneut versucht.
export function loadKopieDetails() {
  if (!loadKopieDetails.promise) {
    loadKopieDetails.promise = fetchKopieJson("museen-details.json").then(validateKopieDetails);
    loadKopieDetails.promise.catch(() => {
      loadKopieDetails.promise = null;
    });
  }
  return loadKopieDetails.promise;
}
