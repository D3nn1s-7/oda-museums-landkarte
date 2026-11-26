// --- Karte (Leaflet, OpenStreetMap, Bündelung) ---------------------

import { GERMANY, categoryLabels, getOdasAppBasePath } from "./datenkopie.js";
import { detailButtonHtml, escapeHtml, museumNameHtml, openDetail } from "./museum-details.js";

function getGermanyBounds() {
  return [[GERMANY.south, GERMANY.west], [GERMANY.north, GERMANY.east]];
}

// Rechteck um den Umkreis. Ein Breitengrad misst rund 111,32 km, ein Längengrad
// schrumpft mit dem Kosinus der Breite.
function regionBounds(region) {
  const { lat, lng } = region.center;
  const dLat = region.radiusKm / 111.32;
  const dLng = region.radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  return [[lat - dLat, lng - dLng], [lat + dLat, lng + dLng]];
}

// Ohne Filter Deutschlandansicht oder der eingestellte Umkreis, mit Filter das Rechteck
// um alle Treffer mit Koordinate.
function mapBoundsFor(hits, active, region) {
  const points = active ? hits.filter((museum) => museum.position).map((museum) => museum.position) : [];
  if (!points.length) return region ? regionBounds(region) : getGermanyBounds();
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]];
}

function popupHtml(museum) {
  const details = [museum.locality, categoryLabels(museum).join(", ")].filter(Boolean).map(escapeHtml).join(" · ");
  return `<div class="ml-popup"><strong>${museumNameHtml(museum)}</strong><div class="small">${details}</div>
    ${detailButtonHtml(museum, "Details", "btn btn-primary btn-sm mt-2")}</div>`;
}

const vendorLoads = new Map();

function loadVendorFile(file) {
  const url = `${getOdasAppBasePath()}/${file}`;
  if (vendorLoads.has(url)) return vendorLoads.get(url);
  const pending = new Promise((resolve, reject) => {
    const element = file.endsWith(".css") ? document.createElement("link") : document.createElement("script");
    if (file.endsWith(".css")) {
      element.rel = "stylesheet";
      element.href = url;
    } else {
      element.src = url;
    }
    element.onload = () => resolve();
    element.onerror = () => {
      element.remove();
      vendorLoads.delete(url);
      reject(new Error(`Bibliothek ${file} konnte nicht geladen werden.`));
    };
    document.head.appendChild(element);
  });
  vendorLoads.set(url, pending);
  return pending;
}

// index.html bleibt unverändert, deshalb lädt das Kartenmodul Leaflet und Markercluster selbst nach.
async function ensureMapLibraries() {
  await Promise.all(["vendor/leaflet/leaflet.css", "vendor/markercluster/MarkerCluster.css", "vendor/markercluster/MarkerCluster.Default.css"].map(loadVendorFile));
  await loadVendorFile("vendor/leaflet/leaflet.js");
  await loadVendorFile("vendor/markercluster/leaflet.markercluster.js");
  L.Icon.Default.imagePath = `${getOdasAppBasePath()}/vendor/leaflet/images/`;
}

function createMap(container, state) {
  // Auch die Umrisskarte braucht eine obere Zoomgrenze, damit die Punktbündelung beim Filtern endet.
  const map = L.map(container, { maxZoom: 19 }).fitBounds(getGermanyBounds());
  const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: map.getMaxZoom(),
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende',
  }).addTo(map);
  map.attributionControl.addAttribution(
    'Bundesländer: <a href="https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_vg_nuts.pdf" target="_blank" rel="noopener">© BKG (2026) dl-de/by-2-0</a>, bearbeitet',
  );
  const cluster = L.markerClusterGroup({ showCoverageOnHover: false, chunkedLoading: true });
  map.addLayer(cluster);
  // Leaflet gibt Klicks aus Kärtchen nicht an die Seite weiter, deshalb eigener Listener.
  map.on("popupopen", (event) => {
    const button = event.popup.getElement() && event.popup.getElement().querySelector("[data-detail]");
    if (button) button.addEventListener("click", () => openDetail(state, button.dataset.detail, button));
  });
  return { map, cluster, tiles, markers: new Map() };
}

export function updateMarkers(mapState, hits, active, region) {
  mapState.cluster.clearLayers();
  mapState.markers.clear();
  const markers = hits.filter((museum) => museum.position).map((museum) => {
    const marker = L.marker([museum.position.lat, museum.position.lng], { title: museum.name, alt: museum.name });
    marker.bindPopup(() => popupHtml(museum));
    mapState.markers.set(museum.id, marker);
    return marker;
  });
  mapState.cluster.addLayers(markers);
  // Ohne Animation: zwei schnelle Filterwechsel würden sich sonst gegenseitig überschreiben.
  mapState.map.fitBounds(mapBoundsFor(hits, active, region), { padding: [20, 20], maxZoom: 13, animate: false });
}

// --- Karte ohne Internet ------------------------

// Umrisskarte, wenn der Browser offline ist oder drei Kacheln scheitern, bevor eine geladen hat.
function shouldUseOutlineMap({ online, tileErrors, tileLoads }) {
  return online === false || (tileLoads === 0 && tileErrors >= 3);
}

// GeoJSON-Reihenfolge [Länge, Breite] in Leaflet-Reihenfolge [Breite, Länge].
function outlineLatLngs(polygons) {
  return polygons.map((polygon) => polygon.map((ring) => ring.map(([lng, lat]) => [lat, lng])));
}

function useOutlineMap(mapState, laender) {
  if (mapState.outline) return;
  mapState.map.removeLayer(mapState.tiles);
  mapState.outline = L.layerGroup(
    laender.laender.map((land) => L.polygon(outlineLatLngs(land.land), { color: "#6c757d", weight: 1, fillColor: "#f1f3f5", fillOpacity: 1, interactive: false })),
  ).addTo(mapState.map);
  mapState.map.getContainer().classList.add("ml-map-outline");
  const note = L.control({ position: "topright" });
  note.onAdd = () => {
    const box = L.DomUtil.create("div", "ml-map-note");
    box.textContent = "Kartenhintergrund nicht erreichbar, vereinfachte Karte";
    return box;
  };
  note.addTo(mapState.map);
}

function watchTiles(mapState, laender) {
  const counts = { tileErrors: 0, tileLoads: 0 };
  const check = () => {
    if (shouldUseOutlineMap({ online: navigator.onLine, ...counts })) useOutlineMap(mapState, laender);
  };
  mapState.tiles.on("tileload", () => { counts.tileLoads += 1; });
  mapState.tiles.on("tileerror", () => { counts.tileErrors += 1; check(); });
  check();
}

export async function initMap(state, container, filtersActive) {
  const { signal } = state;
  if (!container) return;
  try {
    await ensureMapLibraries();
  } catch (error) {
    if (!signal.aborted) container.innerHTML = `<div class="alert alert-warning m-2">${escapeHtml(error.message)}</div>`;
    return;
  }
  if (signal.aborted) return;
  state.map = createMap(container, state);
  if (state.region) {
    // Grenze des eingestellten Umkreises als dünne Linie.
    const { lat, lng } = state.region.center;
    L.circle([lat, lng], { radius: state.region.radiusKm * 1000, color: "#6c757d", weight: 1, fill: false, interactive: false }).addTo(state.map.map);
  }
  watchTiles(state.map, state.laender);
  updateMarkers(state.map, state.hits, filtersActive(state.filters), state.region);
  performance.mark("ml-karte-bereit");
}

export function showOnMap(state, id) {
  const marker = state && state.map && state.map.markers.get(id);
  const root = document.getElementById("ml-detail");
  if (root) bootstrap.Modal.getOrCreateInstance(root).hide();
  if (!marker) return;
  state.detailTrigger = null;
  state.map.map.getContainer().scrollIntoView({ block: "center" });
  state.map.cluster.zoomToShowLayer(marker, () => marker.openPopup());
}
