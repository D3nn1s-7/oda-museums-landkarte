/*
 * Museums-Landkarte Deutschland, Open Data App auf Basis der Vorlage oda-generic.
 * Die Vorlage ruft app() für die Startseite auf und onPageLeave() vor jedem Seitenwechsel.
 * Museumsdaten kommen über das ODAS-/dzt-Relay, als Rückfall aus der Kopie in app/data/.
 */

// ODAS lädt diesen Einstieg als klassisches Skript. Der Browser lädt die Fachmodule relativ dazu.
async function loadMuseumModules() {
  if (!app.modules) {
    const [daten, region, treffer, details] = await Promise.all([
      import("./museen/datenkopie.js"),
      import("./museen/region.js"),
      import("./museen/treffer.js"),
      import("./museen/museum-details.js"),
    ]);
    app.modules = { daten, region, treffer, details };
  }
  return app.modules;
}

function app(configdata = {}, root) {
  if (!root) throw new Error("Der Inhaltsbereich der App wurde nicht gefunden.");
  app.controller = new AbortController();
  // ODAS kann den aktiven Menüpunkt sofort setzen, auch wenn die Museumsdaten noch laden.
  startMuseums(configdata, root, app.controller.signal);
}

async function startMuseums(configdata, root, signal) {
  try {
    const modules = await loadMuseumModules();
    if (signal.aborted) return;
    const { daten, region, treffer } = modules;
    // Eine falsch eingetragene Region wird sofort gemeldet, ohne Museumsdaten zu laden.
    const config = region.readRegionConfig(configdata);
    root.innerHTML = treffer.loadingHtml({ loaded: 0, total: null });
    const onProgress = (progress) => {
      const box = root.querySelector('[data-region="loading"]');
      if (box && !signal.aborted) box.outerHTML = treffer.loadingHtml(progress);
    };
    const sourceUrl = getOdasApiUrl(configdata, "dztsparql");
    // Erst die Region klären (nur wenn eine eingetragen ist), dann die Museumsdaten laden.
    // So löst eine unbekannte Postleitzahl keinen Abruf aus.
    const umkreis = config ? await region.loadRegion(config, { signal }) : null;
    if (signal.aborted) return;
    const [result, laender] = await Promise.all([
      loadMuseumData({ sourceUrl, signal, onProgress }),
      region.loadLaender({ signal }),
    ]);
    if (signal.aborted) return;
    if (umkreis) result.museums = region.museumsInRegion(result.museums, umkreis);
    region.assignStates(result.museums, laender);
    result.museums = region.museumsInGermany(result.museums, laender);
    treffer.addSearchText(result.museums, umkreis);
    const loadDetails = result.mode === "live"
      ? id => loadLiveDetails(sourceUrl, id, { signal })
      : async id => (await daten.loadKopieDetails()).get(id) || daten.emptyDetails();
    app.state = treffer.showMuseums(root, result, laender, umkreis, signal, loadDetails);
  } catch (error) {
    if (signal.aborted || error?.name === "AbortError") return;
    if (app.modules) root.innerHTML = app.modules.treffer.loadErrorHtml(error);
    else root.textContent = "Die App-Dateien konnten nicht geladen werden. Bitte laden Sie die Seite erneut.";
  }
}

// Wird von der Vorlage vor jedem Seitenwechsel aufgerufen: laufende Abrufe abbrechen.
function onPageLeave() {
  if (app.controller) app.controller.abort();
  app.controller = null;
  // Ein offenes Detailfenster sofort schließen. Sonst bliebe nach der Zurück-Taste
  // die Abdunklung stehen und die Seite wäre gesperrt.
  const modal = document.getElementById("ml-detail");
  const opened = modal && bootstrap.Modal.getInstance(modal);
  if (opened) {
    modal.classList.remove("fade");
    opened.hide();
  }
  if (app.state) clearTimeout(app.state.searchTimer);
  if (app.state && app.state.map) app.state.map.map.remove();
  app.state = null;
}

/*
 * Diese Funktion kann Bibliotheken und benötigte Skripte laden.
 */
function addToHead() {}

/**
 * Löst eine benannte Datenressource aus configdata.apiurls auf.
 * Neue apiurls-Form (typ: "array"); das frühere skalare apiurl wird nicht mehr gelesen.
 * @param {Object} configdata
 * @param {string} name - der name-Schlüssel des gewünschten Eintrags
 * @returns {string} getrimmte URL, oder "" für den Zustand "keine Quelle konfiguriert"
 */
function getOdasApiUrl(configdata, name) {
  const liste = Array.isArray(configdata && configdata.apiurls)
    ? configdata.apiurls
    : [];
  const treffer = liste.find((eintrag) => eintrag && eintrag.name === name);
  return String((treffer && treffer.url) || "").trim();
}

// --- Startablauf: live, sonst lokale Kopie --------------------------

async function loadMuseumData({ sourceUrl, signal, timeoutMs = 15000, onProgress, loadLive = loadLiveBasics, loadKopie = app.modules.daten.loadKopieBasics } = {}) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (signal) signal.addEventListener("abort", stop);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  let reason;
  try {
    if (!sourceUrl) throw app.modules.daten.dztError("NO_SOURCE", "Es ist keine Live-Datenquelle konfiguriert.");
    const live = await loadLive({ sourceUrl, signal: controller.signal, onProgress });
    const { museums } = mergeBasicRows(live.rows);
    return { mode: "live", museums, loadedAt: new Date().toISOString(), reason: null };
  } catch (error) {
    if (signal && signal.aborted) throw error;
    reason = timedOut
      ? { code: "TIMEOUT", message: `Die Live-Daten kamen nicht innerhalb von ${app.modules.treffer.formatCount(timeoutMs / 1000)} Sekunden.` }
      : { code: (error && error.code) || "NETWORK", message: (error && error.message) || String(error) };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", stop);
    stop(); // noch laufende Anfragen des Live-Versuchs beenden
  }
  // Rückfall: ausschließlich die vollständige lokale Kopie, keine Mischung mit Live-Daten.
  try {
    const kopie = await loadKopie({ signal });
    return { mode: "kopie", museums: kopie.museums, loadedAt: kopie.createdAt, reason };
  } catch (error) {
    if (error && error.name === "AbortError") throw error;
    const combined = app.modules.daten.dztError("NO_DATA", "Weder Live-Daten noch die lokale Datenkopie sind verfügbar.");
    combined.live = reason;
    combined.kopie = { code: (error && error.code) || "NETWORK", message: (error && error.message) || String(error) };
    throw combined;
  }
}

// --- Grunddaten zusammenführen -------------------------------------

// Deutsch vor „ohne Sprache“ vor anderen Sprachen, bei Gleichstand alphabetisch.
function pickText(values) {
  const rank = (lang) => {
    const l = String(lang || "").toLowerCase();
    if (l === "de" || l.startsWith("de-")) return 0;
    return l === "" ? 1 : 2;
  };
  const texts = values
    .filter((entry) => entry && typeof entry.value === "string" && entry.value.trim())
    .map((entry) => ({ value: entry.value.trim(), rank: rank(entry.lang) }))
    .sort((a, b) => a.rank - b.rank || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0));
  return texts.length ? texts[0].value : "";
}

function sortedUnique(values) {
  return [...new Set(values.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()))].sort();
}

function firstSorted(values) {
  return sortedUnique(values)[0] || "";
}

function groupRowsBy(rows, field) {
  const groups = new Map();
  for (const row of rows) {
    const key = row?.[field];
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

// Alle Teile einer Adresse stammen aus demselben Adressknoten. Hat ein Museum mehrere
// Adressen, gewinnt die mit Ort und PLZ, bei Gleichstand die alphabetisch erste (Ort, PLZ,
// Straße). Tabelle und Detailfenster wählen so dieselbe Adresse.
function pickAddress(rows) {
  const addresses = [...groupRowsBy(rows, "address").values()].map((nodeRows) => {
    const part = (field) => firstSorted(nodeRows.map((row) => row[field]));
    const address = { street: part("street"), postalCode: part("postalCode"), locality: part("locality") };
    const filled = Number(Boolean(address.locality)) + Number(Boolean(address.postalCode));
    // Eine leere Straße sortiert ans Ende: Bei gleichem Ort und gleicher PLZ gewinnt die Adresse mit Straße.
    return { address, filled, key: `${address.locality}\n${address.postalCode}\n${address.street || "\uffff"}` };
  });
  addresses.sort((a, b) => b.filled - a.filled || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return addresses.length ? addresses[0].address : { street: "", postalCode: "", locality: "" };
}

function mergeBasicRows(rows) {
  const { getMuseumCategories, getMuseumTypes, parseCoordinate } = app.modules.daten;
  const regionPrefix = "https://gdz.bkg.bund.de/Gebietseinheiten/rg/";
  const statePrefix = "https://germany.travel/bundeslaender/";
  const museumTypes = new Set(getMuseumTypes());
  const categories = getMuseumCategories();
  const byId = new Map();
  let rejected = 0;
  for (const row of rows) {
    // Zeilen ohne Kennung sortiert schon das Einlesen aus und zählt sie dort als rejectedRows.
    if (!row || typeof row.id !== "string" || !row.id) continue;
    if (!byId.has(row.id)) byId.set(row.id, []);
    byId.get(row.id).push(row);
  }

  const museums = [];
  for (const id of [...byId.keys()].sort()) {
    const group = byId.get(id);
    const types = new Set(group.map((row) => row.type).filter(Boolean));
    if (![...types].some((type) => museumTypes.has(type))) {
      rejected += 1;
      continue;
    }

    // Breite und Länge immer aus demselben Geoknoten, gültiger Knoten mit kleinster IRI.
    const geos = new Map();
    for (const row of group) {
      if (row.geo && !geos.has(row.geo)) geos.set(row.geo, parseCoordinate(row.lat, row.lng));
    }
    const geoIds = [...geos.keys()].sort().filter((geo) => geos.get(geo));
    const position = geoIds.length ? geos.get(geoIds[0]) : null;

    // Orte (Reisegebiete, DZT-Bundesländer) mit ihren Namen sammeln.
    const places = new Map();
    for (const row of group) {
      if (!row.place) continue;
      if (!places.has(row.place)) places.set(row.place, []);
      if (row.placeName) places.get(row.place).push({ value: row.placeName, lang: row.placeNameLang });
    }
    const placeIds = [...places.keys()].sort();
    const regions = placeIds
      .filter((place) => place.startsWith(regionPrefix))
      .map((place) => ({ id: place, name: pickText(places.get(place)) || place.slice(regionPrefix.length) }));
    const dztStates = [...new Set(placeIds
      .filter((place) => place.startsWith(statePrefix))
      .map((place) => pickText(places.get(place)))
      .filter(Boolean))].sort();

    const address = pickAddress(group);
    museums.push({
      id,
      name: pickText(group.map((row) => ({ value: row.name, lang: row.nameLang }))),
      schemaMuseum: types.has("https://schema.org/Museum"),
      categories: categories.filter((category) => types.has(category.type)).map((category) => category.key),
      locality: address.locality,
      postalCode: address.postalCode,
      position,
      regions,
      dztStates,
      state: null,
    });
  }
  return { museums, rejected };
}

// --- Abfragen und Abruf über das ODAS-/dzt-Relay ------------------

// IRIs und Cursorwerte werden geprüft, bevor sie in eine Abfrage kommen.
function checkIriText(value) {
  const text = String(value || "");
  if (!/^https?:\/\//.test(text) || /[<>"{}|^`\\\s]/.test(text)) {
    throw app.modules.daten.dztError("FORMAT", "Ungültige Kennung in einer Abfrage.");
  }
  return text;
}

function sparqlIri(value) {
  return `<${checkIriText(value)}>`;
}

function museumTypeValues(variable) {
  return `VALUES ?${variable} { ${app.modules.daten.getMuseumTypes().map((type) => `<${type}>`).join(" ")} }`;
}

function buildBasicsQuery({ after = "", upTo = null } = {}) {
  const from = after === "" ? "" : checkIriText(after);
  const upper = upTo === null ? "" : ` && STR(?id) <= ${JSON.stringify(checkIriText(upTo))}`;
  return `PREFIX s: <https://schema.org/>
SELECT ?id ?type ?name ?geo ?lat ?lng ?address ?locality ?postalCode ?place ?placeName WHERE {
  { SELECT DISTINCT ?id WHERE {
      ${museumTypeValues("museumType")} ?id a ?museumType .
      FILTER(STR(?id) > ${JSON.stringify(from)}${upper})
    } ORDER BY STR(?id) LIMIT 1000 }
  { ${museumTypeValues("type")} ?id a ?type }
  UNION { ?id s:name ?name }
  UNION { ?id s:geo ?geo . ?geo s:latitude ?lat ; s:longitude ?lng }
  UNION { ?id s:address ?address . OPTIONAL { ?address s:addressLocality ?locality } OPTIONAL { ?address s:postalCode ?postalCode } }
  UNION { ?id s:containedInPlace ?place .
          FILTER(STRSTARTS(STR(?place), "https://gdz.bkg.bund.de/Gebietseinheiten/rg/") || STRSTARTS(STR(?place), "https://germany.travel/bundeslaender/"))
          OPTIONAL { ?place s:name ?placeName } }
}`;
}

function buildCountQuery() {
  return `SELECT (COUNT(DISTINCT ?id) AS ?count) WHERE { ${museumTypeValues("type")} ?id a ?type }`;
}

async function fetchSparql(sourceUrl, query, { signal } = {}) {
  const { dztError, getOdasAppBasePath } = app.modules.daten;
  if (String(sourceUrl || "").trim() !== "https://proxy.opendatagermany.io/api/ts/v1/kg/sparql") {
    throw dztError("NO_SOURCE", "Es ist keine unterstützte DZT-Datenquelle konfiguriert.");
  }
  const path = `ts/v1/kg/sparql?query=${encodeURIComponent(query)}`;
  const endpoint = `${getOdasAppBasePath()}/dzt?path=${encodeURIComponent(path)}`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      headers: { Accept: "application/sparql-results+json" },
      credentials: "omit",
      signal,
    });
  } catch (error) {
    if (error && error.name === "AbortError") throw error;
    throw dztError("NETWORK", "Die Datenquelle konnte nicht erreicht werden.");
  }
  if (response.status === 401 || response.status === 403) {
    throw dztError("ACCESS", "Der Zugriff auf die Datenquelle wurde abgelehnt.", response.status);
  }
  if (response.status === 404) throw dztError("RELAY", "Das DZT-Relay wurde nicht gefunden.", 404);
  if (response.status === 429) throw dztError("RATE_LIMIT", "Das Abfragelimit der Datenquelle ist erreicht.", 429);
  if (!response.ok) throw dztError("HTTP", `Die Datenquelle antwortet mit HTTP ${response.status}.`, response.status);
  try {
    return await response.json();
  } catch (error) {
    if (error && error.name === "AbortError") throw error;
    throw dztError("FORMAT", "Die Antwort der Datenquelle ist kein gültiges JSON.");
  }
}

function readBindings(json) {
  if (!json || !json.results || !Array.isArray(json.results.bindings)) {
    throw app.modules.daten.dztError("FORMAT", "Die Antwort der Datenquelle hat eine unerwartete Form.");
  }
  return json.results.bindings;
}

// Liest eine SPARQL-Zeile. Unerwartete Termtypen machen die ganze Zeile ungültig (null).
function readBindingRow(binding, fields) {
  if (!binding || typeof binding !== "object") return null;
  const row = {};
  for (const [name, kinds] of Object.entries(fields)) {
    const term = binding[name];
    if (term === undefined) continue;
    if (!term || typeof term.value !== "string" || !kinds.includes(term.type)) return null;
    row[name] = term.value;
    if (term["xml:lang"]) row[`${name}Lang`] = term["xml:lang"];
  }
  return row;
}

function basicRowFromBinding(binding) {
  const literal = ["literal", "typed-literal"];
  const row = readBindingRow(binding, {
    id: ["uri"], type: ["uri"], name: literal, geo: ["uri", "bnode"], lat: literal, lng: literal,
    address: ["uri", "bnode"], locality: literal, postalCode: literal, place: ["uri"], placeName: literal,
  });
  return row && row.id ? row : null;
}

// --- Grunddaten in parallelen ID-Bereichen laden -------------------

// Feste, lückenlose Bereiche (from exklusiv, to inklusiv). Grenzen: IDs an den
// Positionen 1/6 bis 5/6 des Datenstands vom 12.10.2026. Sie bestimmen nur das
// Tempo, nicht die Vollständigkeit.
function getIdRanges() {
  const bounds = [
    "https://dztkg.destination.one/item/open-data-niedersachsen-tourismus/POI/p_100028729",
    "https://dztkg.destination.one/item/open-data-nrw-only/POI/p_100048627",
    "https://dztkg.destination.one/item/open-data-sachsen-tourismus/POI/p_100143984",
    "https://mein.toubiz.de/api/v1/article/d9eab20e-bd7d-4e16-8e68-2035e7879edd",
    "https://thuecat.org/resources/025490836487-rwzk",
  ];
  const points = ["", ...bounds, null];
  return bounds.concat([null]).map((to, index) => ({ from: points[index], to }));
}

// Lädt einen Bereich Seite für Seite. Eine Seite mit weniger als 1.000 IDs ist die letzte.
async function loadRange(range, fetchPage, { signal } = {}) {
  let cursor = range.from;
  const rows = [];
  for (;;) {
    if (signal && signal.aborted) throw new DOMException("Abruf abgebrochen.", "AbortError");
    const pageRows = await fetchPage(buildBasicsQuery({ after: cursor, upTo: range.to }));
    const ids = [...new Set(pageRows.map((row) => row.id))].sort();
    for (const id of ids) {
      if (id <= cursor || (range.to !== null && id > range.to)) {
        throw app.modules.daten.dztError("FORMAT", "Die Seiten der Datenquelle sind nicht lückenlos aufsteigend.");
      }
    }
    rows.push(...pageRows);
    if (ids.length < 1000) return rows;
    cursor = ids[ids.length - 1];
  }
}

async function loadLiveBasics({ sourceUrl, signal, onProgress, ranges = getIdRanges(), fetchJson = fetchSparql } = {}) {
  const { dztError, getMuseumTypes } = app.modules.daten;
  const ids = new Set();
  const museumTypes = new Set(getMuseumTypes());
  let total = null;
  let rejectedRows = 0;
  const report = () => onProgress && onProgress({ loaded: ids.size, total });

  // Die Gesamtzahl dient der Fortschrittsanzeige und der Prüfung unten. Scheitert sie, läuft der Abruf weiter.
  const countRequest = fetchJson(sourceUrl, buildCountQuery(), { signal })
    .then((json) => {
      const value = Number(readBindings(json)[0]?.count?.value);
      if (Number.isSafeInteger(value) && value >= 0) total = value;
      report();
    })
    .catch(error => { if (signal?.aborted) throw error; });

  const fetchPage = async (query) => {
    const bindings = readBindings(await fetchJson(sourceUrl, query, { signal }));
    const rows = [];
    for (const binding of bindings) {
      const row = basicRowFromBinding(binding);
      if (row) {
        rows.push(row);
        if (museumTypes.has(row.type)) ids.add(row.id);
      } else rejectedRows += 1;
    }
    report();
    return rows;
  };

  const [parts] = await Promise.all([
    Promise.all(ranges.map((range) => loadRange(range, fetchPage, { signal }))),
    countRequest,
  ]);
  // Zählt die Quelle mehr Einträge, als angekommen sind, wäre das Ergebnis nur ein Teilbestand.
  if (total !== null && ids.size < total) {
    throw dztError("FORMAT", `Der Live-Abruf ist unvollständig: ${ids.size} von ${total} Einträgen.`);
  }
  return { rows: parts.flat(), rejectedRows };
}

// --- Details beim Öffnen eines Museums ------------------------------

function buildDetailQuery(ids) {
  // Mehr als 25 IDs machen die Relay-Adresse zu lang (HTTP 414, gemessen 13.11.2026).
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 25 || new Set(ids).size !== ids.length) {
    throw app.modules.daten.dztError("FORMAT", "Details können für 1 bis 25 verschiedene Museen abgefragt werden.");
  }
  return `PREFIX s: <https://schema.org/>
SELECT ?id ?description ?address ?street ?postalCode ?locality ?website ?image ?imageUrl ?imageLicense ?imageAuthor ?imageHolder ?imageNotice ?imageTitle ?imageSource ?publisherName ?dataLicense WHERE {
  VALUES ?id { ${ids.map(sparqlIri).join(" ")} }
  { ?id s:description ?description FILTER(isLiteral(?description)) }
  UNION { ?id s:description ?descriptionNode . ?descriptionNode s:text ?description }
  UNION { ?id s:address ?address . OPTIONAL { ?address s:streetAddress ?street } OPTIONAL { ?address s:postalCode ?postalCode } OPTIONAL { ?address s:addressLocality ?locality } }
  UNION { ?id s:url ?website }
  UNION { ?id s:image ?image . ?image s:contentUrl ?imageUrl . OPTIONAL { ?image s:license ?imageLicense }
    OPTIONAL { ?image s:copyrightNotice ?imageNotice }
    OPTIONAL { ?image s:name ?imageTitle }
    OPTIONAL { ?image s:url ?imageSource } }
  UNION { ?id s:image ?image . ?image (s:author|s:creator)/s:name? ?imageAuthor FILTER(isLiteral(?imageAuthor)) }
  UNION { ?id s:image ?image . ?image s:copyrightHolder/s:name? ?imageHolder FILTER(isLiteral(?imageHolder)) }
  UNION { ?id s:sdPublisher ?publisher . ?publisher s:name ?publisherName }
  UNION { ?id s:sdLicense ?dataLicense FILTER NOT EXISTS { ?dataLicense s:license ?anyLicense } }
  UNION { ?id s:sdLicense ?licenseNode . ?licenseNode s:license ?dataLicense }
}`;
}

function detailRowFromBinding(binding) {
  const literal = ["literal", "typed-literal"];
  const literalOrUri = ["literal", "typed-literal", "uri"];
  const row = readBindingRow(binding, {
    id: ["uri"], description: literal, address: ["uri", "bnode"], street: literal, postalCode: literal, locality: literal,
    website: literalOrUri, image: ["uri", "bnode"], imageUrl: literalOrUri, imageLicense: ["literal", "typed-literal", "uri", "bnode"],
    imageNotice: literal, imageTitle: literal, imageSource: literalOrUri,
    imageAuthor: literal, imageHolder: literal, publisherName: literal, dataLicense: literalOrUri,
  });
  return row && row.id ? row : null;
}

function mergeDetailRows(rows) {
  const result = new Map();
  for (const [id, group] of groupRowsBy(rows, "id")) {
    const images = groupRowsBy(group, "image");
    result.set(id, {
      description: plainTextFromHtml(pickText(group.map((row) => ({ value: row.description, lang: row.descriptionLang })))),
      address: pickAddress(group),
      website: firstSorted(group.map((row) => row.website)),
      images: [...images.keys()].sort().map((key) => {
        const parts = images.get(key);
        const licenses = sortedUnique(parts.map(row => app.modules.details.photoLicenseUrl(row.imageLicense) || row.imageLicense));
        return {
          url: firstSorted(parts.map((row) => row.imageUrl)),
          license: licenses.length === 1 ? licenses[0] : "",
          notice: sortedUnique(parts.map(row => row.imageNotice)).join(" · "),
          title: pickText(parts.map(row => ({ value: row.imageTitle, lang: row.imageTitleLang }))),
          source: firstSorted(parts.map(row => row.imageSource)),
          author: sortedUnique(parts.map((row) => row.imageAuthor)).join(", "),
          holder: sortedUnique(parts.map((row) => row.imageHolder)).join(", "),
        };
      }).filter((image) => image.url),
      publishers: sortedUnique(group.map((row) => row.publisherName)),
      licenses: sortedUnique(group.map((row) => row.dataLicense)),
    });
  }
  return result;
}

// Beschreibungen enthalten teils HTML. Ausgabe ist immer reiner Text mit Absätzen.
function plainTextFromHtml(text) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return String(text || "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
      if (code[0] === "#") {
        const number = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(number) && number > 0 && number < 0x110000 ? String.fromCodePoint(number) : "";
      }
      return named[code.toLowerCase()] ?? match;
    })
    .replace(/\r/g, "")
    .split("\n").map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function loadLiveDetails(sourceUrl, id, { signal, timeoutMs = 10000, fetchJson = fetchSparql } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const stop = () => controller.abort();
  if (signal) signal.addEventListener("abort", stop);
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const bindings = readBindings(await fetchJson(sourceUrl, buildDetailQuery([id]), { signal: controller.signal }));
    const rows = bindings.map(detailRowFromBinding).filter(Boolean);
    return mergeDetailRows(rows).get(id) || app.modules.daten.emptyDetails();
  } catch (error) {
    if (timedOut) throw app.modules.daten.dztError("TIMEOUT", "Die Details kamen nicht rechtzeitig.");
    throw error;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", stop);
  }
}
