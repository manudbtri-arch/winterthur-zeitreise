# Rundblick-Videos automatisch erzeugen und auf YouTube veröffentlichen

## 1. Videos erzeugen (ohne YouTube)

GitHub → **Actions** → **Rundblick-Videos** → **Run workflow**:

- **Orte:** IDs aus `tools/video-orte.json` (z. B. `winterthur,basel`) oder `alle`. Neue Orte dort ergänzen (Blick wie im Link des 3D-Flugs: `lon`, `lat`, `h`, `hdg`, `pitch`).
- **Formate:** `quer` (16:9, Website, YouTube), `hoch` (9:16, Shorts, Reels, Status), `360` (360°-Video für YouTube VR).
- **YouTube:** `nein`.

Die fertigen Videos liegen danach unten auf der Seite des Laufs unter **Artifacts** (30 Tage), mit einer JSON-Datei mit Titel, Beschreibung und Quellen. Ein Vorschaubild je Video (8 Bilder aus dem Verlauf) steht im Zweig `rundblick-vorschau`.

Dauer (Software-Grafik ohne Grafikkarte): quer oder hoch etwa 80 Minuten (gemessen: Winterthur quer, 552 Bilder in 78 Minuten), 360° etwa 1–3 Stunden je Ort. Bis 4 Videos laufen gleichzeitig.

## 2. YouTube-Zugang einrichten (einmalig, nur der Kanalinhaber)

1. [Google Cloud Console](https://console.cloud.google.com/) → neues Projekt, z. B. «Zeitreise Schweiz».
2. **APIs & Dienste → Bibliothek** → «YouTube Data API v3» → **Aktivieren**.
3. **OAuth-Zustimmungsbildschirm** (Google Auth Platform): Typ **Extern**, App-Name und eigene E-Mail-Adresse eintragen, Bereich `https://www.googleapis.com/auth/youtube.upload` hinzufügen. Veröffentlichungsstatus auf **In Produktion** stellen – im Status «Testen» läuft der Zugang nach 7 Tagen ab. Bei der Anmeldung erscheint dann der Hinweis «Google hat diese App nicht überprüft»; für das eigene Konto mit «Erweitert → Weiter» bestätigen.
4. **Anmeldedaten → Anmeldedaten erstellen → OAuth-Client-ID**, Typ **Desktop-App**. Client-ID und Clientschlüssel notieren.
5. Auf dem eigenen Computer (Node 20 oder neuer, Repository geklont):
   `node tools/youtube-token.mjs <CLIENT_ID> <CLIENT_SECRET>`
   Die angezeigte Adresse öffnen, mit dem Google-Konto des YouTube-Kanals anmelden, freigeben. Im Terminal erscheint der Refresh-Token.
6. GitHub → **Settings → Secrets and variables → Actions → New repository secret**, drei Secrets:
   `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`.

Danach im Workflow bei **YouTube** `private` (empfohlen zum Prüfen), `unlisted` oder `public` wählen. Der Link zum Video steht in der Zusammenfassung des Laufs.

## 3. Öffentlich veröffentlichen

Bei neuen API-Projekten, die Google noch nicht geprüft hat, setzt YouTube hochgeladene Videos auf **privat**, auch wenn `public` gewählt ist. Zwei Wege:

- Videos in YouTube Studio von Hand auf «Öffentlich» stellen, oder
- das Projekt von Google prüfen lassen: [Quota and Compliance Audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits), Antrag über das [YouTube-API-Formular](https://support.google.com/youtube/contact/yt_api_form).

Das Tageskontingent der API reicht für einige Uploads pro Tag ([Kosten je Aufruf](https://developers.google.com/youtube/v3/determine_quota_cost)).

## 4. Monatlich automatisch

Die Action läuft zusätzlich am 5. jedes Monats mit dem nächsten Ort der Liste (quer und hoch). Hochgeladen wird nur, wenn unter **Settings → Secrets and variables → Actions → Variables** die Variable `YOUTUBE_STATUS` auf `private`, `unlisted` oder `public` steht.

## 360°-Video

Die Kamera steht 120 m über dem Ort in der Bildmitte; man schaut sich auf YouTube mit Maus, Finger oder VR-Brille um. Die 360°-Angaben fügt das Werkzeug [google/spatial-media](https://github.com/google/spatial-media) ein; YouTube erkennt das Video daran als 360° ([Hilfe: 360°-Videos hochladen](https://support.google.com/youtube/answer/6178631)). Nach dem Hochladen braucht YouTube oft etwas länger, bis die 360°-Ansicht erscheint.
