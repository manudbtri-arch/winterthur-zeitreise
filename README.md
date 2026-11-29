# Zeitreise Schweiz

Die Schweiz zwischen 1844 und heute: historische Karten und Luftbilder von swisstopo, in 2D und als begehbare 3D-Welt.

- `index.html` – Produkt- und Übersichtsseite mit echtem 3D-Vorschaubild (`assets/`), Beispielorten, Open-Graph-Vorschau und eingebettetem 3D-Flug
- `flug-3d.html` (mit `flug-3d.css`, `flug-3d-shader.js`, `flug-3d-worker.js`) – Siegfriedkarte auf dem 3D-Gelände von swisstopo in Kacheln rund um den Standort bis zum Horizont, Ego-Steuerung mit WASD/Maus bzw. Touch-Joystick (CesiumJS), WebGL-Fallback zur 2D-Karte und Qualitätsstufen (Niedrig/Mittel/Hoch). Heute noch stehende Gebäude erscheinen als echte swissBUILDINGS3D-Modelle, gefiltert nach Baujahr aus dem Gebäuderegister (GWR, über `api3.geo.admin.ch`, Verknüpfung über EGID). Abgerissene Häuser werden im Browser aus den schwarzen Hausflächen der Siegfriedkarte rekonstruiert (Web Worker, Zwischenspeicher in IndexedDB) und mit Satteldächern (oder Stufendächern im Minecraft-Look) auf das Gelände gesetzt. Enthält Analyse nach Bauepoche, Themen aus Bundesdaten (IVS, ISOS, KGS, LUBIS, swissNAMES3D, Gewässer, Arealstatistik), Messwerkzeug (mit Lage in LV95, Geländehöhe und «Messung kopieren», auf dem Handy «Messung teilen»), Bild-, Vorher-Nachher-, CSV- und GeoJSON-Export, «Zitiervorschlag kopieren» (Ort, Jahr, Kartenstand, Link, Abrufdatum) (Bilder auf dem Handy über das System-Teilen), QR-Codes (Ansicht und Geschichte), markierter Punkt aus dem Link (`pin=<lat>,<lon>`, auch ohne weitere Blickangaben), Infokarte belegter Gebäude und Geschichten mit «Angaben kopieren» (Gebäude: Adresse, EGID, Baujahr, LV95, Quelle, Abrufdatum; Geschichte: Zeitraum, Text, Quelle, LV95, Direktlink) und «Koordinaten kopieren» (auf dem Handy jeweils «teilen»), Zeile «Orte mit Geschichten» (Winterthur, Basel, Grindelwald), Übersicht der Tasten (H) sowie Kiosk- und Einbettungsmodus.
- `karte-2d.html` – Zeitregler, Zeitraffer, Wischvergleich, Ortssuche, Geschichten-Marker mit «Orte mit Geschichten» (Zeitraum, «Angaben kopieren» bzw. «teilen», «Zeitraffer von oben»; Geschichten ausserhalb des gezeigten Jahres blass), Lage in LV95 mit Geländehöhe und «Koordinaten kopieren» bzw. «teilen», Link zu einem Punkt und «Diesen Punkt im 3D-Flug ansehen», Messwerkzeug mit Link zur Messung und «Messung kopieren» bzw. «teilen», Link und QR-Code zur Ansicht, «Zitiervorschlag kopieren» bzw. «teilen», «Bild speichern» (PNG mit Karte, Jahr, Lage LV95, Quelle und Abrufdatum; auf dem Handy teilen), Sprunglink «Zur Steuerung» für Tastatur und Bildschirmleser, auf Touch-Geräten Tasten in Fingergrösse, Druck (Ctrl+P) nur der Karte mit Quellenzeile und Druckdatum, Kiosk-Modus für Ausstellungen (`?kiosk=1`: ohne Navigation, Export und Links nach aussen, Zeitregler in Schleife nach 30 Sekunden ohne Berührung, Neustart nach zwei Minuten), «Einbetten (Code für Website)» mit iframe-Code (`?embed=1`: Steuerung eingeklappt, Link «In voller Grösse öffnen», Mausrad erst nach Klick), auf dem Handy im Querformat schmale Steuerung (Leaflet)
- `zeitraffer.html` – Zeitraffer von oben für bestimmte Bereiche: 8 kuratierte Schweizer Entwicklungs-Orte (u. a. Sulzer-Areal Winterthur, Flughafen Zürich-Kloten, Zürich-West, Basel Rheinhafen, Grande Dixence, Grindelwald- und Aletschgletscher, Bern Wankdorf) sowie jeder beliebige Ausschnitt der Schweiz per Suche/Verschieben, dazu die Geschichten von Winterthur, Basel und Grindelwald als Ausschnitte (Zeile «Orte mit Geschichten», `?stories=`; mit Zeitraum, Link «Quelle öffnen» und Direktsprung zur Geschichte im 3D-Flug); echte Luftbild- und Karten-Epochen bis heute (automatisch über swisstopo-Releases/Flugjahre ohne leere Stände), Vorher/Jetzt-Wischvergleich, Epochen-Streifen, PNG- (auf dem Handy teilen) und WebM-Video-Export, «Zitiervorschlag kopieren», Permalink und QR-Code, Druck (Ctrl+P) von Bild und Epochen-Streifen mit Quellenzeile und Druckdatum, Kiosk-Modus für Ausstellungen (`?kiosk=1`: Schleife, ohne Export und Links nach aussen, Neustart nach zwei Minuten ohne Berührung), «Einbetten (Code für Website)» mit iframe-Code (`?embed=1`: nur Bühne, Abspielen, Darstellung und Epochen-Streifen, Link «In voller Grösse öffnen»), Bühne für Bildschirmleser beschriftet
- `methodik.html` – Datenquellen, Verfahren, Genauigkeit, bekannte Grenzen, Export-Spalten und Zitiervorschlag, mit Druckansicht als PDF-Beilage (Fusszeile mit Adresse und Druckdatum)
- `unterricht.html` – Unterrichtsvorschlag mit acht Aufträgen für Schulen, druckbar als Arbeitsblatt mit Auswahl der Aufträge (Häkchen; als Link teilbar mit `?auftraege=1,6,8`); jeder Druck nennt am Ende Adresse, Druckdatum und Datenquellen
- `stories/` – Belegte Geschichten an Orten (`winterthur.json`, `basel.json`, `grindelwald.json`), Partner-Anleitung (`README.md`) und Browser-Editor (`werkstatt.html`, Import und Export als JSON oder Tabelle, Beispiel-Dateien als Vorlage, QR-Blatt für Tafeln mit Druckdatum)
- `fonts/` – Selbst gehostete Schriftart Archivo (WOFF2, SIL OFL 1.1), ohne Abruf bei Google Fonts
- `tests/bildtest.mjs` – Automatischer Bildtest über GitHub Actions (`.github/workflows/bildtest.yml`)

Alle Seiten zeigen bei Tastaturbedienung einen sichtbaren Fokusrahmen; auf Touch-Geräten sind Bedienelemente mindestens 44 px hoch.

Läuft über GitHub Pages. Lokal geöffnet (Doppelklick auf die Datei) lädt das 3D-Gelände nicht, weil der Browser von einer lokalen Datei aus keine Daten fremder Server nachladen darf.

## Datenquellen

Alle Daten: © swisstopo, BFS, ASTRA, BAK, BABS (offene Behördendaten, OGD), direkt über `wmts.geo.admin.ch`, `3d.geo.admin.ch` und `api3.geo.admin.ch`.

| Ebene | Layer | Zeitraum |
|---|---|---|
| Landeskarte-Zeitreihe | `ch.swisstopo.zeitreihen` | 1844–2021 |
| Siegfriedkarte (+ Blatteinteilung) | `ch.swisstopo.hiks-siegfried`, `…metadata` | 1870–1949 |
| Dufourkarte | `ch.swisstopo.hiks-dufour` | 1845–1865 |
| Luftbilder (heute / Archiv / LUBIS) | `ch.swisstopo.swissimage`, `…-product`, `…lubis-*` | 1926–heute |
| Gelände | `ch.swisstopo.terrain.3d` | aktuell |
| Baujahre | `ch.bfs.gebaeude_wohnungs_register` (GWR) | aktuell |
| Gebäude / Brücken / Bäume | `ch.swisstopo.swissbuildings3d.3d`, `…swisstlm3d.3d`, `…vegetation.3d` | aktuell |
| Bundesdaten-Themen | IVS (ASTRA), ISOS (BAK), KGS (BABS), swissNAMES3D, Gewässer, Arealstatistik (BFS) | aktuell |
