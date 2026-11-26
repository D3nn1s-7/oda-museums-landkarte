# Museums-Landkarte Deutschland

Die App **Museums-Landkarte Deutschland** zeigt mehr als 5.000 Museen aus dem DZT Knowledge Graph auf einer Deutschlandkarte. Besucherinnen und Besucher finden Museen nach Name, Ort, Bundesland, Reisegebiet und Museumsart und sehen, wie sich die Einträge über Deutschland verteilen.

Die App ist für die Verwendung im [Open Data App Store](https://open-data-app-store.de/) gemacht und folgt der [Open-Data-App-Spezifikation](https://open-data-apps.github.io/open-data-app-docs/open-data-app-spezifikation/). Weitere Apps: [Open Data Apps auf GitHub](https://github.com/open-data-apps).

## Funktionen

- Kennzahlen zu den aktuellen Treffern: Museums-Einträge, Einträge auf der Karte, Bundesländer und Reisegebiete mit Treffern
- Deutschlandweite Suche nach Museumsname, Ort oder PLZ. Im eingestellten Umkreis durchsucht das Feld nur Museumsnamen. Alle Auswahlfilter wirken zusammen.
- Karte mit OpenStreetMap, gebündelten Punkten und Kärtchen je Museum
- Bundesland-Diagramm rechts neben der Karte, ein Klick auf ein Land filtert Karte und Tabelle
- Bei höchstens einem zugeordneten Bundesland im eingestellten Umkreis entfallen Bundesland-Kennzahl, Filter, Diagramm und Tabellenspalte. Die Karte nutzt die ganze Breite. Der Datenstand bleibt abrufbar.
- Eine gerahmte, sortierbare Tabelle aller Treffer mit standardmäßig 20 Zeilen je Seite. Im Tabellenkopf stehen 10, 20 und 50 zur Wahl. Oben zeigen die Pfeile und der Trefferbereich die aktuelle Position. Beim Blättern bleibt der Bildausschnitt erhalten. Bei der Einordnung werden Satzzeichen übergangen und Zahlen numerisch sortiert. Die angezeigten Namen stammen aus der Quelle.
- Detailfenster mit Beschreibung, Adresse, Website, Fotos mit Bildnachweis, Herausgeber und Datenlizenz
- Vereinfachte Karte aus Länderumrissen, wenn der Kachelserver nicht erreichbar ist
- Handy-Ansicht mit Karte, zweispaltiger Treffertabelle (Name und Ort), Diagramm und einklappbaren Filtern
- Regionale Einschränkung für Portalbetreiber: Mit Ort, Postleitzahl und Umkreis zeigt die App nur Museen einer Region, ohne Angabe ganz Deutschland

## Für wen ist diese App?

Diese App richtet sich an Museumsbesucher, Ausflügler und alle, die eine Region über ihre Museen kennenlernen möchten. Voraussetzung ist kein spezielles Datenwissen. Wer eine Karte bedienen kann, kann die App direkt nutzen.

## Datenformat

Quelle ist der [DZT Knowledge Graph](https://open-data-germany.org/) (Open Data Germany), abgefragt per SPARQL über das ODAS-`/dzt`-Relay.

- **Auswahl:** Einträge mit dem Typ `https://schema.org/Museum` oder einem der ODTA-Typen `ArcheologyMuseum`, `ArtMuseum`, `EthnologyMuseum`, `HistoryMuseum`, `ScienceMuseum`, `TechnicalMuseum` (`https://odta.io/voc/`). Namen und Stichwörter spielen keine Rolle.
- **Grunddaten beim Start:** IRI, Typen, `schema:name`, `schema:geo` (Breite und Länge aus demselben Geoknoten), `schema:address` (Ort, PLZ), `schema:containedInPlace` mit BKG-Reisegebiet (`https://gdz.bkg.bund.de/Gebietseinheiten/rg/…`) und DZT-Bundesland.
- **Details beim Öffnen:** `schema:description` (auch als Knoten mit `schema:text`), Adresse, `schema:url`, `schema:image` mit `contentUrl`, `license`, `author`/`creator`, `copyrightHolder`, `copyrightNotice`, Bildtitel und Quelladresse, `schema:sdPublisher`, `schema:sdLicense` (auch als Knoten mit `schema:license`).
- **Zusammenführung:** Alle Zeilen mit derselben IRI ergeben einen Eintrag. Dasselbe Museum kann unter verschiedenen IRIs mehrfach vorkommen, wenn mehrere Datenlieferanten es melden (Datenstand 13.11.2026: 189 Gruppen mit gleichem Namen und Ort).
- **Bundesland:** berechnet aus der Koordinate mit den Ländergrenzen des BKG (VG250, Stand 01.01.2026). Die DZT-Angabe dient nur zum Vergleich. Museen mit einer Koordinate außerhalb aller Länderflächen liegen im Ausland und erscheinen nicht.
- **Datenlage:** Die Länder liefern sehr unterschiedlich viele Einträge. Die Zahlen je Bundesland zeigen die Datenabdeckung, nicht die tatsächliche Museumsdichte.

Datenmodell der Grunddaten: [`assets/schema.json`](assets/schema.json).

## Bildnachweise

Die App zeigt Fotos mit eigener CC0-, CC-BY- oder CC-BY-SA-Lizenz. Bei CC BY und CC BY-SA muss eine Namensnennung oder ein aussagekräftiger Bildnachweis vorliegen. Am Bild stehen die gelieferten Nachweise sowie Links zur Bildquelle und zur Lizenz. Unklare und eingeschränkte Fotos bleiben ausgeblendet. Die Bilddateien lädt der Browser erst beim Öffnen der Details. Die Regel gilt für Live-Daten und Datenkopie. CC0 setzt für die Anzeige keinen Namen voraus. Bei allen zugelassenen Fotos bleiben vorhandene Nachweise sichtbar. [DZT-AGB, § 3](https://open-data-germany.org/wp-content/uploads/2026/11/2026-11-AGB-Datennutzer-Knowledge-Graph_DZT-1.pdf) · [DZT-Hinweise zu Bildlizenzen](https://changelog-dzt-kg.readme.io/docs/211-licensing)

## Lokale Datenkopie

Die App bringt eine vollständige Kopie der Museumsdaten mit:

- `app/data/museen-grunddaten.json` – Grunddaten aller Einträge
- `app/data/museen-details.json` – Details aller Einträge, nur geladen, wenn die App mit der Kopie läuft
- `app/data/bundeslaender.json` – vereinfachte Ländergrenzen (BKG VG250)
- `app/data/plz-de.json` – Postleitzahlen mit Orten und Koordinaten (GeoNames), nur geladen, wenn eine Region eingestellt ist

Ist der Live-Abruf nach 15 Sekunden nicht vollständig oder scheitert er, nutzt die App die Kopie und zeigt deren Datum an. Live-Daten und Kopie werden nie gemischt.

Die Kopie wird vor jeder neuen Veröffentlichung aktualisiert. Ihr Datum zeigt die App im Datenhinweis an.

## Technik

### Systemvoraussetzungen

- Docker mit Docker Compose für den lokalen Test

### Starten

```bash
make up      # App unter http://localhost:8090
make down
```

Lokal gibt es kein `/dzt`-Relay. Die App zeigt dann die lokale Datenkopie mit dem Hinweis „Die Live-Daten waren gerade nicht erreichbar“. Live-Daten gibt es nur in einer ODAS-Instanz.

### Aufbau der App

Die App basiert auf der Vorlage [oda-generic](https://github.com/open-data-apps/oda-generic). ODAS startet die App über `app/app.js`. Der Browser lädt die Fachmodule direkt aus `app/museen/`. Ein Build-Schritt entfällt.

### Vom Start zur Museumsansicht

1. **Region klären.** Ist eine PLZ eingestellt, bestimmt die App den Mittelpunkt aus ihrem eigenen PLZ-Verzeichnis. Bei einer ungültigen Region zeigt sie einen Hinweis.
2. **Museen laden.** Die App ruft die Grunddaten über das DZT-Relay ab und führt Zeilen mit derselben Museumskennung zusammen. Meldet die Quelle mehr Museen als angekommen sind, scheitert der Datenabruf oder dauert er länger als 15 Sekunden, verwendet die App die vollständige lokale Kopie.
3. **Museen einordnen.** Bei eingestellter Region wählt die App zuerst die Museen im Umkreis aus. Für den so bestimmten Bestand ermittelt sie das Bundesland aus Koordinate und Ländergrenzen. Danach entfernt sie Museen, deren Koordinate in keiner Länderfläche liegt. Museen ohne Koordinate bleiben. Ohne Region berücksichtigt sie ganz Deutschland.
4. **Museum finden und öffnen.** Suche und Filter steuern Karte, Tabelle und Kennzahlen. Das Diagramm erlaubt den Vergleich mit anderen Bundesländern. Wer ein Museum öffnet, erhält die Details aus derselben Quelle wie die Grunddaten.

### Wichtige Dateien

- `app/app.js` – Einstieg, Seitenwechsel, DZT-Abfragen und Zusammenführen der Antworten
- `app/museen/datenkopie.js` – lokale Museumsdaten laden und prüfen, gemeinsame Regeln für Museumstypen und Koordinaten
- `app/museen/region.js` – Bundesland aus der Koordinate bestimmen und Museen im PLZ-Umkreis auswählen
- `app/museen/karte.js` – Karte aufbauen, Marker bündeln, Umrisse bei fehlenden Kartenkacheln anzeigen
- `app/museen/treffer.js` – Suche, Filter, Kennzahlen, Bundeslanddiagramm und Ergebnistabelle
- `app/museen/museum-details.js` – Detailfenster, Fotos, Bildnachweise und Lizenzlinks
- `app/app.css` – Fachstil
- `app/data/` – lokale Datenkopie und Ländergrenzen
- `app/vendor/` – Bootstrap, Leaflet, Leaflet.markercluster (siehe `app/vendor/THIRD-PARTY-NOTICES.md`)
- `app-package.json`, `odas-config/config.json` – Paketangaben und lokale Testkonfiguration

## Konfiguration (Instanz)

| Schlüssel | Bedeutung |
|---|---|
| `seitentitel`, `titel`, `icon` | Titel im Browser-Tab, Titel in der Kopfzeile, Portal-Logo |
| `kontakt`, `impressum`, `datenschutz`, `fusszeile` | Texte des Portalbetreibers |
| `beschreibung` | Seite „Über diese App“ |
| `brandingCSS`, `brandingCSSFile` | Optionales Branding |
| `ort` | Name zur eingestellten PLZ, zum Beispiel „Tangermünde“. Das Feld darf bei gesetzter PLZ leer bleiben. |
| `plz` | Fünfstellige Postleitzahl als Mittelpunkt des Umkreises. Sie schaltet die regionale Einschränkung ein. |
| `radiusKm` | Umkreis in Kilometern: 5, 10, 25, 50 oder 100, Standard 25. Wirkt nur mit Postleitzahl. |
| `urlDaten` | Beschreibungsseite der Datenquelle (Open Data Germany) |
| `apiurls` → `dztsparql` | SPARQL-Endpunkt des DZT Knowledge Graph, Standard `https://proxy.opendatagermany.io/api/ts/v1/kg/sparql`. Abruf ausschließlich über das Relay der Instanz. Leer oder nicht erreichbar: lokale Datenkopie. |

Die App deklariert den ODAS-Dienst `tourismus-odg`. Es gibt keinen `proxyAktiv`-Schalter.

### Regionale Einschränkung

Sind Ort und PLZ leer, zeigt die App alle Museen in Deutschland. Mit Postleitzahl zeigt sie nur Museen, die höchstens den eingestellten Umkreis vom Mittelpunkt entfernt sind. Kennzahlen, Filter, Karte, Diagramm und Tabelle beziehen sich dann auf diese Region. Museen ohne Koordinate erscheinen im Regionalbetrieb nicht.

- **Mittelpunkt:** Die App schlägt die Postleitzahl im mitgelieferten Verzeichnis nach. Gehören mehrere Orte zur Postleitzahl, gilt der Ort, dessen Name im Feld `ort` steht. Sonst gilt die Mitte aller Orte der Postleitzahl.
- **Beispiel:** `ort` „Tangermünde“, `plz` „39590“, `radiusKm` „25“.
- **Fehlerhafte Angaben:** Bei einer unbekannten oder ungültigen Postleitzahl und bei einem Ort ohne Postleitzahl zeigt die App einen Hinweis statt der Daten.
- **Titel:** Für eine regionale Instanz lässt sich der Titel über `titel` und `seitentitel` anpassen.

## Beim Aufruf kontaktierte Drittanbieter

Alle für die Darstellung benötigten Programmbibliotheken werden lokal aus `app/vendor/` ausgeliefert. Beim Aufruf werden dafür keine externen Server kontaktiert.

Museumsdaten werden ausschließlich über das serverseitige `/dzt`-Relay der App-Instanz geladen, der Browser sendet keine direkte Anfrage an den DZT Knowledge Graph.

Folgende externe Server werden kontaktiert:

- **OpenStreetMap (`tile.openstreetmap.org`):** Kartenkacheln werden direkt aus dem Browser geladen. Dabei erhält der Kartendienst die IP-Adresse und technische Angaben der Verbindung.
- **Bildanbieter der Datenlieferanten:** Beim Öffnen der Details eines Museums lädt der Browser dessen Fotos direkt von den jeweiligen Bildservern. Diese erhalten die IP-Adresse und technische Angaben der Verbindung. Ohne Öffnen der Details werden keine Fotos geladen.

Websites von Museen werden erst nach einem Klick auf den Link geöffnet.

## Lizenzen

- Programmcode: MIT, siehe [`LICENSE`](LICENSE)
- Bibliotheken: siehe [`app/vendor/THIRD-PARTY-NOTICES.md`](app/vendor/THIRD-PARTY-NOTICES.md)
- Museumsdaten: Lizenz je Eintrag laut Datenlieferant, angezeigt im Detailfenster
- Postleitzahlen: © GeoNames, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), Lizenztext in `app/data/LICENSE-GeoNames-CC-BY-4.0.txt`
- Ländergrenzen: © BKG (2026) [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [Datenquellen](https://sgx.geodatenzentrum.de/web_public/gdz/datenquellen/datenquellen_vg_nuts.pdf), in WGS84 umgerechnet und vereinfacht

## Autor

Ondics GmbH, Esslingen am Neckar
