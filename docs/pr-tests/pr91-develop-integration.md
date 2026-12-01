# PR91: develop-Integration

17.11.2026. Head fea5fa5e16f89730b7df090d8cca4d8081112c46 mit develop bafddb5fdcc6976e6f9bca974854d6f5431bd746 konfliktfrei zusammengeführt. UIScene-/Fingerprint-Baseline und SQLite-Installeroverride tatsächlich integriert; Tourenlogik unverändert.

App und Backend frisch per npm ci installiert. Backend 58/58 Tests bestanden, einschließlich Tourautomatisierung/API, Geometrie und Routengültigkeit. App 32 gezielte Suites zu Touren, GPX, Zeitwahl, Gruppen, Offline und Konfiguration: 168/168 bestanden. Die vorhandene Zeitwahlregression prüft die obere 720-Minuten-Grenze rechnerisch; dies ersetzt keinen nativen Gestentest.

Kein neuer nativer Build, keine Hosted-/Produktionsänderung. Native obere Gestengrenze sowie produktiver Schema-/API-Rollout bleiben außerhalb dieser Integrationsabnahme.

## Abnahme mit Sonderstempeln und Meldungen

1. Dezember 2026. Runtime-Stand `ed72914` mit `develop` `b4ce652` (#89 und #123). 453 App-Tests in 88 Suites, 103 CAP-Tests, 44 CI-/Release-Tests, TypeScript und der Basic-Webexport sind bestanden.

Chromium mit dem echten CAP-Backend und einer isolierten SQLite-Kopie. Nach Login und Onboarding lieferte die Suche ab „Parkplatz für 57“ mit drei Stunden fünf Vorschläge. Für den gezielten zweiten Lauf wurde der lokale Graph auf die fünf Kanten einer gemischten Runde begrenzt und die Sonnenklippe als Sonderstempel mit freigegebener Testmeldung gekennzeichnet. Die Route enthielt drei reguläre Stempel und den Sonderstempel, während Fortschritt und Gesamtzahl jeweils drei meldeten.

- OpenFreeMap-Kacheln, Richtungsmarkierung, blaues Parkplatz-P, rote unbesuchte Stempel und der violette Sonderstempel mit Defektmarkierung waren sichtbar. [Vorschlagskarte](evidence/pr91-special-stamp-proposal-web.png)
- Das Stationsblatt zeigte die Meldung. Die Stationsaktion öffnete die Sonderstempel-Detailseite mit dem Wortlaut der Testmeldung. Nach Rückkehr blieb der Vorschlag erhalten.
- Speichern ließ den Vorschlag stehen. „Gespeichert · Bearbeiten“ öffnete den Editor. Nach „Fertig“ zeigte die gespeicherte Route dieselbe Sonderstation mit Meldung und drei regulären Stempeln. [Gespeicherte Tour](evidence/pr91-special-stamp-saved-web.png)

Die native Kernabnahme für Zeitwahl, Stationsblatt, Speichern, Wiederöffnen und GPX ist in [der früheren iOS-Abnahme](pr91-native-merge-ready.md) belegt. Für diese Integration wurden die native Komponente mittels App-Tests und die neue Kombination im Browser geprüft. Android, neue native Gesten- und Flugmodustests wurden nicht erneut ausgeführt. Die Testmeldung, die Klassifizierung und die Graphänderung lagen ausschließlich in der temporären Datenbank.

[Entscheidungen für PR #91](entscheidungen-pr91.md)
