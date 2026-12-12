# Entscheidungen und Abnahme zu App-PR #63

## Merge nach `develop`

- Ausgangspunkt war PR-Head `9dce209`. Integriert wurde `develop` bis `6f8f939` mit Sonderstempeln, Themenheften und Tourenautomatik. Im Profil bleiben Themenhefte, Kontodatenschutz und Rechtliches erreichbar. Die Tourenautomatik übernimmt die neue Wegsuche und Gruppenstatistik. Blockierte Konten in beiden Richtungen werden vor Freundschaftsprüfung und Stempelabfrage aus der Gruppe entfernt. Temporäre Startkoordinaten werden auch bei einem Fehler in der Parkplatzabfrage gelöscht.
- Der Export enthält die eigenen Abzeichen-Einstellungen. Die Löschung entfernt sie und bereinigt persönliche Auditkennungen in gemeinsam genutzten Themenheften und Defektmeldungen. Geteilte Inhalte und die Bearbeiterkennungen anderer Konten bleiben erhalten.
- Die GitHub-API meldete für `develop` keine aktiven Branchregeln (`GET /rules/branches/develop`) und keinen klassischen Branchschutz (`GET /branches/develop/protection`, HTTP 404 „Branch not protected“). Beim Ausgangsstand waren alle gelisteten Checks als optional markiert und keine Review-Threads offen. Für die Abnahme des finalen Heads werden die PR-Checks, der Konfliktstatus, der Review-Status und das Ziel `develop` nochmals geprüft. Der PR-Titel entspricht Conventional Commits. Gemergt wird per Squash.
- Die Produktions- und OTA-Workflows laufen bei Pushes auf `main`. Der automatische PR-Preview-Deploy benötigt das `preview`-Label. Der Squash nach `develop` startet die Produktionsveröffentlichung nicht.

## Testnachweise

- App: 456 Tests in 89 Suites, TypeScript, gezieltes ESLint für das Profil, OTA-Fingerprint-Test und vollständiger Expo-Webexport mit Basic-Authentifizierung und lokalem Backend.
- Backend: 119 CAP-Tests, 45 Release-Automationstests und PostgreSQL-Schemakompilierung. Der HTTP-Regressionstest prüft die Tourenautomatik mit Blockierungen in beiden Richtungen und einer weiterhin vorhandenen Freundschaft.
- Die [Datenschutz-HTTP-Tests](../../backend/hwb/test/account-privacy.test.js) verwenden synthetische Basic-Testkonten. Der Export enthält eigene Besuche, Notizen, Meldungen, Abzeichen-Einstellungen und bytegleiche Base64-Bilddaten. Fremde Bilder und Daten bleiben ausgeschlossen. Eine falsche Bestätigung ergibt HTTP 400. Nach bestätigter Löschung sind die eigenen Daten und Bezüge entfernt, fremde Daten bleiben erhalten und die vorherige Anmeldung ergibt HTTP 401. Die externe Löschwarteschlange wird mit simuliertem Provider-Fehler und anschließender erfolgreicher Wiederholung geprüft.
- Die fünf Datenschutz-HTTP-Tests bestanden zusätzlich am lokalen CAP-Prozess mit PostgreSQL in `hwb-staging`. Ein separates, zufällig benanntes Schema enthielt ausschließlich die synthetischen Testdaten. CAP nutzte die Staging-Runtime-Rolle mit TLS-Zertifikatsprüfung. Das temporäre Schema wurde entfernt und seine Entfernung abgefragt. Für diese Abnahme lief CAP im Basic-Modus. Externe Auth-Identitäten wurden nicht angelegt oder gelöscht.

## Produktionsfreigabe

`npm run check:legal-release --prefix backend/hwb` endet für diesen Stand mit Exit 1. Offen sind `SUPABASE_AUTH_MIGRATION`, `LEGAL_TRANSFER_DETAILS`, der Cloud-Run-Löschjob mit verifiziertem Scheduler, die produktive Provider-Löschkonfiguration und die CORS-Allowlist. Der feste Migrationsblocker und der Entwurfshinweis in den Rechtstexten bleiben bestehen.

PR #63 verwendet in der regulären Anmeldung weiterhin Auth0. Die separate #119-Abnahme auf `hwb-staging` belegt Supabase-Passwortanmeldung, Recovery-Callback, CAP-Profilzugriff und die HTTP-401-Antwort nach globalem Logout. Die Ergebnisse beziehen sich auf den dort geprüften Migrationsstand. Die Produktionsmigration, Providerlöschung und Scheduler-Abnahme erfolgen im vorgesehenen Folgeablauf. Vertrags- und Transferangaben, produktive Datenbankrechte, Native-/Store-Abnahme und Betriebsnachweise bleiben Punkte der [Release-Checkliste](../app-release-checklist.md). Es wurden keine Verträge bestätigt und keine produktiven Konten oder Daten bearbeitet.
