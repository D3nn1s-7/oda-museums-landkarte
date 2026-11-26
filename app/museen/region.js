import { dztError, fetchKopieJson } from "./datenkopie.js";

// Liest die Einstellungen der regionalen Einschränkung.
// Ohne Ort und Postleitzahl gibt es keine Region, die App zeigt ganz Deutschland.
export function readRegionConfig(configdata = {}) {
  const ort = String(configdata.ort ?? "").trim();
  const plz = String(configdata.plz ?? "").trim();
  if (!plz) {
    if (ort) throw dztError("CONFIG", "Für die regionale Einschränkung fehlt die Postleitzahl.");
    return null;
  }
  if (!/^\d{5}$/.test(plz)) {
    throw dztError("CONFIG", `Die Postleitzahl „${plz}“ ist ungültig. Sie muss aus fünf Ziffern bestehen.`);
  }
  const radius = Number(configdata.radiusKm);
  return { ort, plz, radiusKm: [5, 10, 25, 50, 100].includes(radius) ? radius : 25 };
}

// --- Bundesland aus der Koordinate (Punkt-in-Fläche) ---------------

// Ordnet die Kanten eines Rings einmalig Breitenbändern von 0,02° zu. Für einen Punkt
// zählen nur Kanten, deren Breitenbereich den Punkt einschließt, also genügt sein Band.
// Das Ergebnis bleibt dasselbe, die Berechnung wird um ein Vielfaches schneller.
function ringBands(ring) {
  const cache = ringBands.cache || (ringBands.cache = new WeakMap());
  let index = cache.get(ring);
  if (index) return index;
  const size = 0.02;
  const minY = Math.min(...ring.map((point) => point[1]));
  const bands = new Map();
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const low = Math.floor((Math.min(ring[i][1], ring[j][1]) - minY) / size);
    const high = Math.floor((Math.max(ring[i][1], ring[j][1]) - minY) / size);
    for (let band = low; band <= high; band += 1) {
      if (!bands.has(band)) bands.set(band, []);
      bands.get(band).push(ring[i], ring[j]);
    }
  }
  index = { minY, size, bands };
  cache.set(ring, index);
  return index;
}

// Strahlverfahren: Ein waagerechter Strahl vom Punkt aus kreuzt den Rand einer
// Fläche ungerade oft, wenn der Punkt innen liegt. Ring = [[lng, lat], ...].
function pointInRing(lng, lat, ring) {
  const { minY, size, bands } = ringBands(ring);
  const edges = bands.get(Math.floor((lat - minY) / size)) || [];
  let inside = false;
  for (let e = 0; e < edges.length; e += 2) {
    const [xi, yi] = edges[e];
    const [xj, yj] = edges[e + 1];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Erster Ring außen, weitere Ringe sind Löcher.
function pointInPolygon(lng, lat, polygon) {
  return pointInRing(lng, lat, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(lng, lat, hole));
}

// Wählt für die Flächenprüfung die Länder aus, deren Begrenzungsrechteck den Punkt enthält.
function candidateStates({ lat, lng }, laender) {
  return laender.laender.filter(({ bbox }) => lng >= bbox[0] && lat >= bbox[1] && lng <= bbox[2] && lat <= bbox[3]);
}

// Erst Landflächen (BKG GF 4), dann weitere Flächen (GF 1 bis 3: Gewässer und Land ohne
// Struktur, etwa Hafenbecken, Küstengewässer, Bodensee). Nur ein eindeutiger Treffer zählt.
export function assignState(position, laender) {
  if (!position) return null;
  const { lat, lng } = position;
  const candidates = candidateStates(position, laender);
  for (const part of ["land", "weitere"]) {
    const hits = candidates.filter((land) => land[part].some((polygon) => pointInPolygon(lng, lat, polygon)));
    if (hits.length === 1) return { key: hits[0].key, name: hits[0].name };
    if (hits.length > 1) return null;
  }
  return null;
}

export async function loadLaender({ signal } = {}) {
  const doc = await fetchKopieJson("bundeslaender.json", signal);
  const ok = doc && doc.meta && Array.isArray(doc.laender) && doc.laender.length === 16 &&
    doc.laender.every((land) => land && typeof land.key === "string" && typeof land.name === "string" &&
      Array.isArray(land.bbox) && land.bbox.length === 4 && Array.isArray(land.land) && Array.isArray(land.weitere));
  if (!ok) throw dztError("FORMAT", "Die Länderflächen sind ungültig.");
  return doc;
}

export function assignStates(museums, laender) {
  for (const museum of museums) museum.state = assignState(museum.position, laender);
}

// Museen ohne Koordinate oder mit zugeordnetem Bundesland bleiben. Bei den übrigen
// genügt ein Flächentreffer, auch wenn die Bundeslandzuordnung mehrdeutig war.
export function museumsInGermany(museums, laender) {
  return museums.filter((museum) => {
    if (!museum.position || museum.state) return true;
    const { lat, lng } = museum.position;
    const containsPoint = (polygon) => pointInPolygon(lng, lat, polygon);
    return candidateStates(museum.position, laender)
      .some(({ land, weitere }) => land.some(containsPoint) || weitere.some(containsPoint));
  });
}

// --- Regionale Einschränkung -------------

// Großkreis-Entfernung zweier Punkte in Kilometern (Haversine-Formel, Erdradius 6.371 km).
function distanceKm(a, b) {
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Bestimmt den Mittelpunkt der Region aus dem Postleitzahl-Verzeichnis. Zu einer
// Postleitzahl können mehrere Orte gehören: Passt der Name im Feld „Ort“ zu einem davon,
// gilt dessen Koordinate. Sonst gilt die Mitte (Median), die einzelne Ausreißer nicht verschieben.
export function resolveRegion(config, doc) {
  if (!doc || !doc.plz || typeof doc.plz !== "object") {
    throw dztError("FORMAT", "Das Postleitzahl-Verzeichnis ist ungültig.");
  }
  const places = doc.plz[config.plz];
  if (!Array.isArray(places) || !places.length) {
    throw dztError("CONFIG", `Die Postleitzahl „${config.plz}“ steht nicht im mitgelieferten Verzeichnis.`);
  }
  const wanted = normalizeSearchText(config.ort);
  const match = wanted && places.find(([name]) => normalizeSearchText(name) === wanted);
  const center = match
    ? { lat: match[1], lng: match[2] }
    : { lat: median(places.map((place) => place[1])), lng: median(places.map((place) => place[2])) };
  return { ...config, center };
}

export async function loadRegion(config, { signal } = {}) {
  return resolveRegion(config, await fetchKopieJson("plz-de.json", signal));
}

// Museen ohne Koordinate entfallen, weil ihre Entfernung nicht berechenbar ist.
export function museumsInRegion(museums, region) {
  return museums.filter((museum) => museum.position && distanceKm(region.center, museum.position) <= region.radiusKm);
}

export function normalizeSearchText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/\s+/g, " ")
    .trim();
}
