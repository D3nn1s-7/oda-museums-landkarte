import { categoryLabels, getMuseumCategories } from "./datenkopie.js";
import { normalizeSearchText } from "./region.js";
import { detailButtonHtml, escapeHtml, museumNameHtml, openDetail } from "./museum-details.js";
import { initMap, showOnMap, updateMarkers } from "./karte.js";

function regionLineHtml(region) {
  if (!region) return "";
  const place = region.ort ? `${escapeHtml(region.ort)} (PLZ ${region.plz})` : `PLZ ${region.plz}`;
  return `<p class="fw-semibold mb-2">Museen im Umkreis von ${region.radiusKm} km um ${place}</p>`;
}

export function addSearchText(museums, region = null) {
  for (const museum of museums) {
    museum.searchText = normalizeSearchText(region ? museum.name : `${museum.name} ${museum.locality} ${museum.postalCode}`);
  }
}

function formatDateDe(iso) {
  return new Date(iso).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatTimeDe(iso) {
  return new Date(iso).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
}

export function formatCount(n) {
  return Number(n || 0).toLocaleString("de-DE");
}

export function loadingHtml({ loaded, total }) {
  const share = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
  const text = total ? `${formatCount(loaded)} von ${formatCount(total)} Museums-Einträgen` : `${formatCount(loaded)} Museums-Einträge geladen`;
  return `<section class="ml-loading" data-region="loading" aria-live="polite">
    <h2 class="h5">Museumsdaten werden geladen …</h2>
    <p class="mb-1">${text}</p>
    <div class="progress" role="progressbar" aria-label="Ladefortschritt" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${share}">
      <div class="progress-bar" style="width: ${share}%"></div>
    </div>
    <p class="small text-muted mt-1">Live aus dem DZT Knowledge Graph. Dauert es länger als 15 Sekunden, nutzt die App die lokale Datenkopie.</p>
  </section>`;
}

// Hinweis über den Kennzahlen, nur wenn die App mit der lokalen Kopie läuft. Im Live-Betrieb
// steht der Stand im Datenhinweis über dem Diagramm.
function sourceBannerHtml(result) {
  if (result.mode === "live") return "";
  const code = result.reason && result.reason.code;
  const why = code === "TIMEOUT"
    ? "Die Live-Daten waren zu langsam."
    : code === "NO_SOURCE"
      ? "Es ist keine Live-Datenquelle konfiguriert."
      : "Die Live-Daten waren gerade nicht erreichbar.";
  return `<div class="alert alert-warning small py-2" role="status"><strong>Lokale Datenkopie vom ${formatDateDe(result.loadedAt)}.</strong> ${why}</div>`;
}

export function loadErrorHtml(error) {
  const liveTexts = {
    ACCESS: "Der Zugriff auf die DZT-Datenquelle wurde abgelehnt. Bitte informieren Sie den Portalbetreiber.",
    RELAY: "Das DZT-Relay fehlt in dieser Instanz. Bitte informieren Sie den Portalbetreiber.",
    NO_SOURCE: "Es ist keine Live-Datenquelle konfiguriert.",
    TIMEOUT: "Die Live-Daten kamen nicht rechtzeitig.",
    RATE_LIMIT: "Das Abfragelimit der Datenquelle ist erreicht. Bitte später erneut versuchen.",
  };
  if (error && error.code === "CONFIG") {
    return `<div class="alert alert-warning" role="alert"><strong>Die regionale Einschränkung ist nicht richtig eingestellt.</strong><p class="mb-1">${escapeHtml(error.message)}</p><p class="mb-0 small">Bitte informieren Sie den Portalbetreiber.</p></div>`;
  }
  if (!error || error.code !== "NO_DATA") {
    return `<div class="alert alert-danger" role="alert"><strong>Die Museumsdaten konnten nicht aufbereitet werden.</strong><p class="mb-0 small">${escapeHtml((error && error.message) || String(error))}</p></div>`;
  }
  const live = liveTexts[error.live && error.live.code] || "Die Live-Daten waren nicht erreichbar.";
  const kopie = error.kopie && error.kopie.code === "FORMAT"
    ? "Die lokale Datenkopie ist ungültig."
    : "Die lokale Datenkopie konnte nicht geladen werden.";
  return `<div class="alert alert-danger" role="alert"><strong>Keine Museumsdaten verfügbar.</strong><p class="mb-1">${escapeHtml(live)}</p><p class="mb-0">${escapeHtml(kopie)}</p></div>`;
}

// --- Filter, Kennzahlen, Sortierung, Seiten ------------------------

function matchesState(museum, key) {
  return !key || (key === "none" ? !museum.state : museum.state?.key === key);
}

export function filterMuseums(museums, filters) {
  const words = normalizeSearchText(filters.text).split(" ").filter(Boolean);
  return museums.filter(museum => {
    if (words.some(word => !museum.searchText.includes(word)) || !matchesState(museum, filters.state)) return false;
    if (filters.region && (filters.region === "none" ? museum.regions.length : !museum.regions.some(r => r.id === filters.region))) return false;
    if (filters.category && (filters.category === "none" ? museum.categories.length : !museum.categories.includes(filters.category))) return false;
    return true;
  });
}

// „Nicht zugeordnet“ und „Ohne Region“ zählen bei Ländern und Reisegebieten nicht mit.
function computeKpis(hits, totalCount) {
  const onMap = hits.filter((museum) => museum.position).length;
  return {
    entries: hits.length,
    total: totalCount,
    onMap,
    withoutPosition: hits.length - onMap,
    states: new Set(hits.filter((museum) => museum.state).map((museum) => museum.state.key)).size,
    regions: new Set(hits.flatMap((museum) => museum.regions.map((region) => region.id))).size,
  };
}

// Das Diagramm berücksichtigt alle Filter außer dem Bundesland-Filter.
function countByState(museums, states) {
  const counts = new Map(states.laender.map((land) => [land.key, 0]));
  let none = 0;
  for (const museum of museums) {
    if (museum.state) counts.set(museum.state.key, (counts.get(museum.state.key) || 0) + 1);
    else none += 1;
  }
  const list = states.laender
    .map((land) => ({ key: land.key, name: land.name, count: counts.get(land.key) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "de"));
  return states.none === false ? list : [...list, { key: "none", name: "Nicht zugeordnet", count: none }];
}

// Welche Länder Diagramm und Auswahlliste zeigen. Deutschlandweit alle 16 und „Nicht
// zugeordnet“. Im Umkreis nur Länder, in denen ein Museum des Bestands liegt.
function visibleStates(museums, laender, region) {
  if (!region) return { laender: laender.laender, none: true };
  const keys = new Set(museums.filter((museum) => museum.state).map((museum) => museum.state.key));
  return { laender: laender.laender.filter((land) => keys.has(land.key)), none: museums.some((museum) => !museum.state) };
}

function buildFilterOptions(museums, states) {
  const sortedOptions = (options, missingLabel) => {
    options.sort((a, b) => a.text.localeCompare(b.text, "de"));
    if (missingLabel) options.push({ value: "none", text: missingLabel });
    return options;
  };
  const regions = new Map();
  for (const museum of museums) {
    for (const { id, name } of museum.regions) regions.set(id, { value: id, text: name });
  }
  return {
    states: sortedOptions(states.laender.map(({ key, name }) => ({ value: key, text: name })), states.none === false ? "" : "Nicht zugeordnet"),
    regions: sortedOptions([...regions.values()], "Ohne zugeordnete Region"),
    categories: sortedOptions(getMuseumCategories().map(({ key, label }) => ({ value: key, text: label })), "Ohne nähere Art"),
  };
}

const germanOrder = new Intl.Collator("de", { ignorePunctuation: true, numeric: true });

function sortValue(museum, column) {
  if (column === "locality") return museum.locality || "";
  if (column === "state") return museum.state ? museum.state.name : "";
  if (column === "region") return museum.regions.map((region) => region.name).join(", ");
  if (column === "category") return categoryLabels(museum).join(", ");
  return museum.name || "";
}

// Deutsche Sortierung, leere Werte immer am Ende.
function sortMuseums(list, column, direction) {
  const factor = direction === "desc" ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = sortValue(a, column);
    const y = sortValue(b, column);
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
    return factor * germanOrder.compare(x, y);
  });
}

export function pageOf(list, page, size = 20) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(pages, Math.max(1, Number(page) || 1));
  const start = (current - 1) * size;
  const items = list.slice(start, start + size);
  return { items, page: current, pages, first: items.length ? start + 1 : 0, last: start + items.length, total: list.length };
}

function activeFilterCount(filters) {
  return ["state", "region", "category"].filter((name) => filters[name]).length;
}

function filtersActive(filters) {
  return Boolean(filters.text.trim()) || activeFilterCount(filters) > 0;
}

// --- Oberfläche: Dashboard ----------------------------------------

export function emptyFilters() {
  return { text: "", state: "", region: "", category: "" };
}

export function createState(result, laender, region = null) {
  const states = visibleStates(result.museums, laender, region);
  return {
    museums: result.museums,
    laender,
    region,
    states,
    mode: result.mode,
    loadedAt: result.loadedAt,
    reason: result.reason,
    filters: emptyFilters(),
    sort: { column: "name", direction: "asc" },
    tablePage: 1,
    pageSize: 20,
    showStates: !region || states.laender.length > 1,
    options: buildFilterOptions(result.museums, states),
  };
}

function shellHtml({ showStates = true, pageSize } = {}) {
  return `<div class="ml-app">
    <div data-region="region"></div>
    <div data-region="banner"></div>
    <div class="row g-2 mb-3" data-region="kpis" aria-live="polite"></div>
    <div class="ml-filters mb-3" data-region="filters"></div>
    <div class="row g-3 ml-dashboard">
      <div class="${showStates ? "col-lg-7" : "col-12"}"><div class="ml-map" data-region="map"></div></div>
      ${showStates ? `<section class="col-lg-5" aria-labelledby="ml-chart-title">
        <h2 class="h5" id="ml-chart-title">Museums-Einträge je Bundesland</h2>
        <div data-region="note"></div>
        <div data-region="chart"></div>
      </section>` : '<div class="col-12" data-region="note"></div>'}
      <section class="col-12" data-region="results" aria-labelledby="ml-table-title">
        <div class="ml-results">
          <div class="ml-results-bar">
            <h2 class="h5 mb-0" id="ml-table-title">Gefundene Museen</h2>
            <div class="ml-page-controls">
              <label class="ml-page-size small">Museen pro Seite
                <select class="form-select form-select-sm" data-page-size>
                  ${[10, 20, 50].map(size => `<option${size === pageSize ? " selected" : ""}>${size}</option>`).join("")}
                </select>
              </label>
              <div class="ml-page-position">
                <span class="small text-muted" data-region="range" role="status" aria-atomic="true"></span>
                <nav data-region="pages" aria-label="Trefferseiten">
                  <button type="button" class="btn btn-sm btn-outline-secondary" data-table-step="-1" aria-label="Zurück" title="Zurück">‹</button>
                  <button type="button" class="btn btn-sm btn-outline-secondary" data-table-step="1" aria-label="Weiter" title="Weiter">›</button>
                </nav>
              </div>
            </div>
          </div>
          <div data-region="table"></div>
        </div>
      </section>
    </div>
    <div class="modal fade" id="ml-detail" tabindex="-1" aria-labelledby="ml-detail-title" aria-hidden="true">
      <div class="modal-dialog modal-lg modal-dialog-scrollable modal-fullscreen-md-down">
        <div class="modal-content">
          <div class="modal-header"><h2 class="modal-title h5" id="ml-detail-title"></h2>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schließen"></button></div>
          <div class="modal-body" data-region="detail"></div>
          <div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Schließen</button></div>
        </div>
      </div>
    </div>
  </div>`;
}

function kpiHtml(kpis, showStates = true) {
  const card = (value, label, sub) => `<div class="col-6 col-md"><div class="ml-kpi card h-100"><div class="card-body p-2">
    <div class="ml-kpi-value">${formatCount(value)}</div><div class="ml-kpi-label">${label}</div><div class="small text-muted">${sub}</div></div></div></div>`;
  return [
    card(kpis.entries, "Museums-Einträge", `von ${formatCount(kpis.total)}`),
    card(kpis.onMap, "auf der Karte", `${formatCount(kpis.withoutPosition)} ohne Koordinate`),
    showStates ? card(kpis.states, "Bundesländer", "mit Treffern") : "",
    card(kpis.regions, "Reisegebiete", "mit Treffern"),
  ].join("");
}

function resetHtml(filters) {
  return filtersActive(filters) ? `<button type="button" class="btn btn-outline-secondary btn-sm" data-action="reset">Filter zurücksetzen</button>` : "";
}

function optionsHtml(label, options, selected) {
  const items = options.map((option) => `<option value="${escapeHtml(option.value)}"${option.value === selected ? " selected" : ""}>${escapeHtml(option.text)}</option>`).join("");
  return `<option value="">${label}: alle</option>${items}`;
}

function selectHtml(name, label, options, selected) {
  return `<div class="ml-filter-select"><label class="visually-hidden" for="ml-filter-${name}">${label}</label>
    <select class="form-select form-select-sm" id="ml-filter-${name}" data-filter="${name}">${optionsHtml(label, options, selected)}</select></div>`;
}

// Die Liste „Reisegebiet“ zeigt nur Gebiete des gewählten Bundeslands. „Museumsart“ nennt je
// Eintrag die Anzahl in der Auswahl aus Suche, Bundesland und Reisegebiet.
function updateFilterLists(state, root) {
  const { filters, museums, options } = state;
  const ids = new Set(museums.filter(m => matchesState(m, filters.state)).flatMap(m => m.regions.map(r => r.id)));
  const regions = options.regions.filter(option => option.value === "none" || ids.has(option.value));
  // Ein Reisegebiet außerhalb des gewählten Bundeslands gilt nicht weiter.
  if (!regions.some(option => option.value === filters.region)) filters.region = "";
  const others = filterMuseums(museums, { ...filters, category: "" });
  const count = key => others.filter(m => key === "none" ? !m.categories.length : m.categories.includes(key)).length;
  const categories = options.categories.map(option => ({ ...option, text: `${option.text} (${formatCount(count(option.value))})` }));
  const fill = (name, html) => {
    const field = root.querySelector(`[data-filter="${name}"]`);
    if (field) field.innerHTML = html;
  };
  fill("region", optionsHtml("Reisegebiet", regions, filters.region));
  fill("category", optionsHtml("Museumsart", categories, filters.category));
}

function filterBarHtml(options, filters, { region, showStates = true } = {}) {
  const label = region ? "Museumsname im Umkreis" : "Museumsname, Ort oder PLZ";
  return `<label class="form-label small fw-semibold mb-1" for="ml-search">${label}</label>
  <div class="ml-filter-row">
    <input type="search" class="form-control form-control-sm" id="ml-search" data-filter="text" value="${escapeHtml(filters.text)}" autocomplete="off">
    <button type="button" class="btn btn-outline-secondary btn-sm d-lg-none" data-region="filtertoggle" data-bs-toggle="collapse" data-bs-target="#ml-filter-selects" aria-expanded="false" aria-controls="ml-filter-selects">${filterToggleLabel(filters)}</button>
    <div class="ml-filter-selects collapse" id="ml-filter-selects" data-region="selects">
      ${showStates ? selectHtml("state", "Bundesland", options.states, filters.state) : ""}
      ${selectHtml("region", "Reisegebiet", options.regions, filters.region)}
      ${selectHtml("category", "Museumsart", options.categories, filters.category)}
    </div>
  </div>
  <div class="ml-filter-reset" data-region="reset">${resetHtml(filters)}</div>`;
}

function filterToggleLabel(filters) {
  const count = activeFilterCount(filters);
  return count ? `Filter (${count})` : "Filter";
}

function updateTableNavigation(root, page) {
  root.querySelector('[data-region="range"]').textContent = page.total
    ? `${formatCount(page.first)}–${formatCount(page.last)} von ${formatCount(page.total)}`
    : "0 Treffer";
  root.querySelector('[data-region="pages"]').hidden = page.pages === 1;
  root.querySelector('[data-table-step="-1"]').disabled = page.page === 1;
  root.querySelector('[data-table-step="1"]').disabled = page.page === page.pages;
}

function tableRowsHtml(items, showStates = true) {
  const cell = (value) => `<td>${value ? escapeHtml(value) : "–"}</td>`;
  return items.map((museum) => `<tr><td>${detailButtonHtml(museum, museumNameHtml(museum), "btn btn-link btn-sm p-0 text-start ml-name")}</td>${cell(museum.locality)}${showStates ? cell(museum.state?.name) : ""}${cell(museum.regions.map((r) => r.name).join(", "))}${cell(categoryLabels(museum).join(", "))}</tr>`).join("");
}

// hasMuseums ist nur falsch, wenn im eingestellten Umkreis gar kein Museum liegt.
export function tableHtml(page, sort, hasMuseums = true, showStates = true) {
  if (!hasMuseums) return '<p class="text-muted">Im Umkreis liegen keine Museums-Einträge.</p>';
  if (!page.items.length) {
    return `<div class="p-3" role="status">Keine Museen passen zu den Filtern.
      <button type="button" class="btn btn-link btn-sm p-0 align-baseline" data-action="reset">Filter zurücksetzen</button></div>`;
  }
  const columns = [["name", "Name"], ["locality", "Ort"], ["state", "Bundesland"], ["region", "Reisegebiet"], ["category", "Museumsart"]];
  const head = columns.filter(([key]) => showStates || key !== "state").map(([key, label]) => {
    const active = sort.column === key;
    const aria = active ? (sort.direction === "asc" ? "ascending" : "descending") : "none";
    const arrow = active ? (sort.direction === "asc" ? " ▲" : " ▼") : "";
    return `<th scope="col" aria-sort="${aria}"><button type="button" class="btn btn-link btn-sm p-0 ml-sort" data-sort="${key}">${label}${arrow}</button></th>`;
  }).join("");
  return `<div class="table-responsive"><table class="table table-sm table-hover mb-0 ml-table">
    <thead><tr>${head}</tr></thead><tbody data-region="rows">${tableRowsHtml(page.items, showStates)}</tbody></table></div>`;
}

// --- Datenhinweis und Balkendiagramm ---------------------

function dataNoteHtml(state) {
  const stand = state.mode === "live"
    ? `Live abgerufen am ${formatDateDe(state.loadedAt)} um ${formatTimeDe(state.loadedAt)} Uhr.`
    : `Lokale Datenkopie vom ${formatDateDe(state.loadedAt)}.`;
  return `<div class="small mb-2" role="note">
    ${state.showStates === false ? "" : `<p class="mb-1">Die Zahlen zeigen, wie viele Einträge die Länder an den DZT Knowledge Graph liefern. Sie zeigen nicht, wie viele Museen es dort tatsächlich gibt.</p>`}
    <details class="text-muted"><summary>${stand}</summary>
      Quelle: DZT Knowledge Graph (Open Data Germany). Ein Museum kann unter mehreren Kennungen erscheinen. Das Bundesland wird aus der Koordinate berechnet.
    </details>
  </div>`;
}

function stateChartHtml(counts, selectedKey) {
  const max = Math.max(0, ...counts.map((entry) => entry.count));
  const rows = counts.map((entry) => {
    const width = max ? Math.round((entry.count / max) * 100) : 0;
    const pressed = entry.key === selectedKey;
    return `<button type="button" class="ml-bar-row${entry.key === "none" ? " ml-bar-none" : ""}${pressed ? " ml-bar-selected" : ""}" data-state="${entry.key}" aria-pressed="${pressed}">
      <span class="ml-bar-label">${escapeHtml(entry.name)}</span>
      <span class="ml-bar-track"><span class="ml-bar" style="width: ${width}%"></span></span>
      <span class="ml-bar-value">${formatCount(entry.count)}</span>
    </button>`;
  }).join("");
  return `<div class="ml-chart" role="group" aria-label="Museums-Einträge je Bundesland, Klick filtert">${rows}</div>
    <p class="small text-muted mt-2">Das Diagramm berücksichtigt alle Filter außer dem Bundesland. Ein Klick auf ein Land filtert danach, ein zweiter Klick hebt den Filter auf.</p>`;
}

function toggleStateFilter(filters, key) {
  return { state: filters.state === key ? "" : key };
}

function setRegion(root, name, html) {
  const element = root.querySelector(`[data-region="${name}"]`);
  if (element) element.innerHTML = html;
}

function renderFirstTablePage(state, root) {
  state.tablePage = 1;
  const page = pageOf(state.hits, 1, state.pageSize);
  root.querySelector('[data-region="results"]').style.minHeight = "";
  updateTableNavigation(root, page);
  setRegion(root, "table", tableHtml(page, state.sort, !state.region || state.museums.length > 0, state.showStates));
}

function render(state, root) {
  updateFilterLists(state, root);
  const chartHits = filterMuseums(state.museums, { ...state.filters, state: "" });
  state.hits = state.filters.state ? chartHits.filter(m => matchesState(m, state.filters.state)) : chartHits;
  setRegion(root, "kpis", kpiHtml(computeKpis(state.hits, state.museums.length), state.showStates));
  setRegion(root, "reset", resetHtml(state.filters));
  const toggle = root.querySelector('[data-region="filtertoggle"]');
  if (toggle) toggle.textContent = filterToggleLabel(state.filters);
  if (state.showStates) setRegion(root, "chart", stateChartHtml(countByState(chartHits, state.states), state.filters.state));
  state.hits = sortMuseums(state.hits, state.sort.column, state.sort.direction);
  renderFirstTablePage(state, root);
  if (state.map) updateMarkers(state.map, state.hits, filtersActive(state.filters), state.region);
}

// Die Filterleiste wird nur einmal gezeichnet. Hier folgen ihre Felder den geänderten Werten,
// etwa nach einem Balkenklick oder nach „Filter zurücksetzen“. Ein gerade getipptes Suchwort
// bleibt dabei stehen.
export function updateFilters(state, root, changes) {
  Object.assign(state.filters, changes);
  for (const [name, value] of Object.entries(changes)) {
    const field = root.querySelector(`[data-filter="${name}"]`);
    if (field && field.value !== value) field.value = value;
  }
  render(state, root);
}

// Der bedienbare Knopf erhält den Tastaturfokus ohne Scrollsprung.
function refocus(root, selector) {
  root.querySelector(`${selector}:enabled`)?.focus({ preventScroll: true });
}

function bindEvents(state, root, signal) {
  root.addEventListener("input", (event) => {
    if (event.target.id !== "ml-search") return;
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(() => updateFilters(state, root, { text: event.target.value }), 200);
  }, { signal });
  root.addEventListener("change", (event) => {
    if (event.target.dataset.pageSize !== undefined) {
      const size = Number(event.target.value);
      if (Number.isInteger(size) && size > 0) {
        state.pageSize = size;
        renderFirstTablePage(state, root);
      }
      return;
    }
    const name = event.target.dataset.filter;
    if (name && name !== "text") updateFilters(state, root, { [name]: event.target.value });
  }, { signal });
  root.addEventListener("click", (event) => {
    const target = event.target.closest("button");
    if (!target) return;
    if (target.dataset.detail) {
      openDetail(state, target.dataset.detail, target);
    } else if (target.dataset.action === "show-on-map") {
      showOnMap(state, target.dataset.id);
    } else if (target.dataset.action === "detail-retry") {
      openDetail(state, target.dataset.id, state.detailTrigger);
    } else if (target.dataset.action === "reset") {
      clearTimeout(state.searchTimer);
      updateFilters(state, root, emptyFilters());
      refocus(root, "#ml-search");
    } else if (target.dataset.sort) {
      const same = state.sort.column === target.dataset.sort;
      state.sort = { column: target.dataset.sort, direction: same && state.sort.direction === "asc" ? "desc" : "asc" };
      state.hits = sortMuseums(state.hits, state.sort.column, state.sort.direction);
      renderFirstTablePage(state, root);
      refocus(root, `[data-sort="${target.dataset.sort}"]`);
    } else if (target.dataset.state) {
      updateFilters(state, root, toggleStateFilter(state.filters, target.dataset.state));
      refocus(root, `[data-state="${target.dataset.state}"]`);
    } else if (target.dataset.tableStep) {
      const page = pageOf(state.hits, state.tablePage + Number(target.dataset.tableStep), state.pageSize);
      // Auf einer kürzeren Seite darf das Dokument nur bis zur aktuellen Scrollposition schrumpfen.
      const section = root.querySelector('[data-region="results"]');
      const viewport = section.ownerDocument.scrollingElement;
      const below = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
      section.style.minHeight = `${Math.max(0, Math.ceil(section.getBoundingClientRect().height - below))}px`;
      state.tablePage = page.page;
      setRegion(root, "rows", tableRowsHtml(page.items, state.showStates));
      updateTableNavigation(root, page);
      if (target.disabled) refocus(root, "[data-table-step]");
    }
  }, { signal });
  // Fotos, die nicht laden, durch einen Hinweis ersetzen.
  root.addEventListener("error", (event) => {
    if (event.target.tagName !== "IMG" || !event.target.closest("[data-region=detail]")) return;
    const hint = document.createElement("div");
    hint.className = "ml-photo-missing small text-muted";
    hint.textContent = "Bild nicht verfügbar";
    event.target.replaceWith(hint);
  }, { capture: true, signal });
}

export function showMuseums(root, result, laender, region, signal, loadDetails) {
  const state = createState(result, laender, region);
  state.signal = signal;
  state.loadDetails = loadDetails;
  root.innerHTML = shellHtml(state);
  bindEvents(state, root, signal);
  // Diese Bereiche ändern sich durch Filter nicht und werden nur einmal gezeichnet.
  setRegion(root, "region", regionLineHtml(region));
  setRegion(root, "banner", sourceBannerHtml(state));
  setRegion(root, "filters", filterBarHtml(state.options, state.filters, state));
  // DOM- und Tastaturreihenfolge folgen dem Layout auch beim Drehen eines Geräts.
  const layout = root.querySelector(".ml-dashboard");
  const chart = layout.querySelector('[aria-labelledby="ml-chart-title"]');
  if (chart) {
    const table = layout.querySelector('[aria-labelledby="ml-table-title"]');
    const desktop = window.matchMedia("(min-width: 992px)");
    const arrange = () => layout.insertBefore(chart, desktop.matches ? table : null);
    arrange();
    desktop.addEventListener("change", arrange, { signal });
  }
  setRegion(root, "note", dataNoteHtml(state));
  render(state, root);
  // Zeitmarke für die Messung der Startzeit (Entwicklerwerkzeuge → Performance).
  if (typeof performance !== "undefined" && performance.mark) performance.mark("ml-dashboard-bereit");
  initMap(state, root.querySelector('[data-region="map"]'), filtersActive);
  return state;
}
