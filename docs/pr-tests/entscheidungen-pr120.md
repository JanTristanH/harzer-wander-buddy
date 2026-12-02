# Entscheidungen und Abnahme für PR #120

Stand 2. Dezember 2026. Übernommener PR-Head `d4c8940`, integrierte
`develop`-Basis `9bd2fe8`, geprüfter Laufzeitstand `ac51de9`.

## Entscheidungen

- Die App wartet mit der Sitzungswiederherstellung auf die Query-Hydration.
  Bei fehlender Verbindung liest sie die gespeicherte Supabase-Sitzung und das
  Profil desselben Kontos. Supabase-Initialisierung und Token-Erneuerung warten
  auf bestätigte Konnektivität. Alte Auth0-Sitzungen folgen der Migrationsregel
  aus #119 und werden gelöscht.
- Supabase-Projekt und Nutzer-ID bestimmen den Besitzer des lokalen Caches.
  Der Wechsel leert den Query-Cache vor der Freigabe des neuen Kontos.
  Gepufferte Schreibvorgänge des vorherigen Caches werden dabei verworfen.
  Die API-interne Nutzer-ID bleibt der Schlüssel für private Abfragen und
  Offline-Einträge. Profile behalten ihren Ladezeitpunkt und werden nach
  15 Minuten bei bestehender Verbindung im Hintergrund aktualisiert.
- Tourlisten laden Wegkanten, Katalogdaten und eindeutige Besuchspaare
  seitenweise gesammelt. Fortschritts- und Gruppenzähler folgen der regulären
  Katalogidentität aus `develop`. Wiederholte Besuche und historische
  Alternativstandorte zählen je regulärer Nummer einmal. Sonderstempel
  bleiben als Tourstationen erhalten.
- Beide Runtime-Images führen CAP, die beiden benötigten Sonderstempel-JSONs,
  `db/init.js` und den Einstieg für den Kontolöschjob mit. `npm ci --omit=dev`
  erhält Laufzeit-Peers. Der Build entfernt das optionale CAP-Entwicklungs-SDK
  und prüft CAP, SDK und SQLite. Für den Expo-Webexport übernimmt das Root-Image
  die öffentlichen Supabase-Buildparameter aus `develop`.
- Die Schema-Migration beim Start bleibt Standard. `DEPLOY_ON_START=false`
  setzt ein bereits migriertes Schema voraus. Die zuvor separat dokumentierten
  Freigaben zum Produktivbetrieb von Supabase bleiben Voraussetzung für einen
  späteren Rollout.

## Ergebnisse

| Prüfung | Ergebnis |
| --- | --- |
| App-Start und Offline-Wechsel | Chromium mit synthetischen Supabase-Sitzungen und `navigator.onLine=false`. Liste und Profil überstanden den Neustart. Nach Wechsel des gespeicherten Kontos und Reload fehlten sowohl die fremde Stempelstelle als auch der alte Snapshot. Profil- und Query-Zeitpunkt blieben beim gleichbleibenden Konto erhalten. 0 API-/Auth-Anfragen, 0 Seitenfehler. |
| Zwei Container-Images | Beide Dockerfiles unter Podman/Linux ARM64 mit Node.js 22 gebaut und auf frischem PostgreSQL 16 getestet. Separater Schema-Deploy sowie Start mit und ohne Startmigration erfolgreich. In beiden Startvarianten antwortete der öffentliche Endpunkt und der Initialisierungsdatensatz für offizielle Meldungen war vorhanden. |
| Supabase und Katalog im Deployment-Image | Web-HTML HTTP 200. Private API anonym und mit ungültigem Token HTTP 401, mit gültigem ES256-Token HTTP 200. Nach Löschen der synthetischen Sitzung in PostgreSQL wieder HTTP 401. Der lokale HTTPS-Testdienst lieferte den öffentlichen Schlüssel und das Testprofil. Admin-Vorschau und Initialisierung auf derselben Wegwerf-Datenbank lieferten 151 Sonderstempel, davon 50 mit Bild und Bildnachweis. |
| iOS-Fortschrittszähler | iPhone 18 Pro mit iOS 27.2 im Simulator. Nach Neustart zeigte die Animation zwischenzeitlich 4 von 10 und 40 %, am Ende 7 von 10 und 70 %. Der zusätzlich besuchte Sonderstempel erschien als letzter Besuch und blieb außerhalb des regulären Fortschritts. Geprüft wurde das aktuelle JS-Bundle in einem vorhandenen iOS-Testpaket mit lokaler Basic-Anmeldung. |
| Automatisierte Tests | 489 App-Jest-Tests inklusive verzögerter Hydration, altem Profilformat, Konto-Wechsel und Prozentanzeige. 129 CAP-Tests, OTA/Fingerprint, TypeScript und ESLint bestanden. ESLint meldete zwei bestehende Warnungen in `map-primitives.ts`. |

[Offline-Profil im Chromium-Test](../screenshots/app-startup-cache/supabase-offline-profile.png) ·
[iOS-Fortschritt nach der Animation](../screenshots/app-startup-cache/ios-regular-progress.png).
Der Browser lud HTML und JavaScript aus dem frisch exportierten Bundle.
Der Browser-Test prüfte den Offline-Zugriff auf gespeicherte Daten.
