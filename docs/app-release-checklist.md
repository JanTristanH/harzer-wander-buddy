# App-Draft-PR: Einrichtung und Abnahmetests

> PR #119 hat Anmeldung, Recovery, Export und Kontolöschung im isolierten Staging
> geprüft. Die nachfolgenden Abschnitte enthalten auch den früheren PR-63-Stand.
> Die [Staging-Abnahme](pr-tests/entscheidungen-pr119.md) trennt den Merge nach
> develop von der ausstehenden Produktionsfreigabe.
> `ready` erfasst die Vollständigkeit der Rechtstexte. `check:legal-release` prüft
> zusätzlich Supabase-Konfiguration, Löschjob, Scheduler-Bestätigung und CORS.
> Architektur, Migration und Rollback stehen im [Auth-Runbook](supabase-auth-migration.md).


Stand: 6. November 2026. Diese Liste gilt ausschließlich für App und Backend. Website-PR und Website-Verträge sind davon getrennt. Die Implementierung ist vorbereitet; produktive Anbieter-/Cloud-Einstellungen und Store-Einreichungen wurden nicht vorgenommen. Offene Punkte bleiben bis zum tatsächlichen Nachweis offen.

## Aktuelle Entscheidung: Supabase Auth im separaten PR

Okta Privacy Team hat laut der vom Betreiber vorgelegten Antwort bestätigt: Der Standard-DPA gilt nicht für Auth0 Free Self-Service. Die Frage ist geklärt; kein weiterer Free-DPA-Supportkontakt erforderlich. Ziel ist Supabase Auth Free im bestehenden London-Projekt. Der [kopierfertige Migrationsprompt](supabase-auth-migration-prompt.md) beschreibt den separaten PR.

Datenschutz- und Löschtexte beschreiben Supabase Auth. Ohne ausgefüllte `LEGAL_TRANSFER_DETAILS` bleiben sie als Entwurf gekennzeichnet. Die Konfigurationsprüfung bestätigt weder Vertragsinhalte noch die Produktionsabnahme.

Die folgenden Betriebsschritte sind auf das Ziel Supabase Auth ausgerichtet; historische Testergebnisse beschreiben weiterhin den damals getesteten Auth0-Code.

## Was der Betreiber außer Testen erledigen muss

Diese Aufgaben benötigen Zugriff auf die jeweiligen Anbieter-/Store-Konten oder eine Betreiberentscheidung. Fehlende Kontonachweise werden nicht durch öffentliche Anbieterunterlagen oder bestandene Code-Tests ersetzt.

| Aufgabe | Konkrete Tätigkeit | Erledigt, wenn … |
| --- | --- | --- |
| Verträge und Rechtstexte | Öffentliche Free-Standardverträge sind im [Vertragsregister](provider-contracts-free.md) recherchiert. Noch Konto-/Billing-Zuordnung und Maps-Nutzungsregeln klären; Supabase-Auth-Migration abnehmen; tatsächliche Loginanbieter, Impressum und Aufbewahrung abgleichen; `LEGAL_TRANSFER_DETAILS` danach finalisieren. | Kontonachweise zum dokumentierten Standard passen; die Supabase-Standard-DPA-Zuordnung für Datenbank und Auth gesichert und Auth0 abgelöst ist. Für Supabase und reguläres GCP keine unnötige zusätzliche Unterschrift/Opt-in verlangen. |
| Supabase-Auth-Einrichtung | Nach Implementierung Projekt-URL, öffentlichen Publishable-Key, serverseitiges Admin-Secret, Redirect-Allowlist und tatsächlich benötigte Loginanbieter konfigurieren; SMTP für E-Mail-Flows klären. | Anmeldung und Kontolöschung funktionieren, neue Profile bleiben von Altprofilen getrennt; Admin-Secret bleibt ausschließlich im Backend/Job. Offene Auth0-Löschaufträge sind abgearbeitet oder sicher separat geroutet. |
| Datenbank und Staging | Separates Backend und separate Testdatenbank bereitstellen, Sicherung mit Löschfrist anlegen und CAP-Schema migrieren; Datenbankzugriff außerhalb des CAP-Backends prüfen. | Tabellen einschließlich `AccountDeletions.lastAttemptAt` und `ExternalUsers.contentRestricted` vorhanden sind und keine ungeschützte Supabase Data API die CAP-Berechtigungen umgeht. |
| Cloud-Betrieb | Cloud Run Job mit demselben Image, PostgreSQL- und künftiger Supabase-Auth-Konfiguration einrichten; Scheduler alle fünf Minuten, dedizierte Service Accounts und Alarmierung konfigurieren. | Erfolgreiche Job-Ausführungen und Rückstau überwacht werden; `ACCOUNT_DELETION_SCHEDULER_CONFIRMED=true` erst nach echtem Scheduler-/Retry-Nachweis gesetzt ist. |
| Produktionskonfiguration und Veröffentlichung | HTTPS-Issuer und produktive CORS-Allowlist setzen, Release-Konfigurationscheck ausführen; Migration und Backend/Web-Deployment über den bestehenden `develop` → `main`-Releaseweg durchführen. | Die öffentlichen Datenschutz-/Löschseiten HTTP 200 liefern, `/legal/content` `ready=true` meldet und kein Entwurfsbanner angezeigt wird. Merge nach `develop` allein veröffentlicht diese Seiten nicht. |
| Store-Konten und Builds | Datenschutz-/Lösch-URLs, Privacy Labels/Data Safety, EU-Händlerangaben und Review-Zugang hinterlegen; Signierung prüfen und neue native Builds erstellen. Aktive Social-Loginanbieter gegen Apples Guideline 4.8 prüfen; ggf. Apple-Login und Tokenwiderruf ergänzen. | Die tatsächlich eingereichten Android-/iOS-Builds mit den Angaben übereinstimmen. OTA allein ersetzt den nötigen nativen Neubau nicht. |
| Laufender Betrieb | Verantwortlichen für Meldungen, Betroffenenanfragen und Löschfehler bestimmen; Reaktions-/Beschwerdeprozess, Sicherungsfristen und Wiederherstellungsverfahren festlegen. | Anfragen bearbeitet werden und gelöschte Konten auch nach einem Datenbank-Restore nicht wieder aufleben. |

**Tatsächlich beobachtet am 29. Oktober 2026:** `https://app.harzer-wander-buddy.de/legal/content`, `/legal/datenschutz` und `/legal/konto-loeschen` antworteten ohne Anmeldung mit HTTP 404. Die Routen sind im Draft-Code vorhanden; ihre Veröffentlichung und vollständige Konfiguration stehen aus. Ein korrekter Store-Link setzt das Backend-Deployment voraus.

**Staging nicht mit Preview verwechseln:** `app/eas.json` verwendet für `preview` derzeit ebenfalls `https://app.harzer-wander-buddy.de`. Für Löschtests muss ein eigener Build mit isoliertem Staging-Backend erstellt werden. Keine echten Nutzer oder das vorhandene Demo-Konto für vollständige Providerlöschungen verwenden.

## Reihenfolge

1. Supabase-Kontounterlagen zuordnen und Supabase Auth produktiv abnehmen; Altprofile ohne Zuordnung erhalten und Auth0-Abschaltung planen.
2. Isoliertes Staging, Datenbankmigration, Backend-Secrets und Löschjob einrichten.
3. Die unten beschriebenen Tests auf Staging durchführen und Belege sichern.
4. Produktiv konfigurieren, Backend/Web-App veröffentlichen und öffentliche URLs prüfen.
5. Neue native Builds testen, Store-Angaben vervollständigen und separat freigeben.

Dieser Feature-PR richtet sich nach `develop`. Produktion wird nach dem vorhandenen Release-Verfahren über `main` veröffentlicht. Merge dieses PRs ersetzt weder Konfiguration noch Tests.

## Checkliste: Anbieter und Rechtstexte

Die öffentliche Recherche vom 30. Oktober 2026 ist im [Free-Vertragsregister](provider-contracts-free.md) mit [Quellenbelegen und Dokumentständen](legal-source-register.json) abgeschlossen. „Öffentliche Vertragsgrundlage gefunden“ und „für das konkrete Konto geltender Vertrag nachgewiesen“ sind getrennte Nachweise.

- [x] **Öffentliche Free-Verträge recherchiert:** Supabase Terms/DPA/SCC, Auth0-PSS/MSA/DPA/Free-Trial-Regeln, Google Cloud Terms/CDPA/Free-Modell, Maps-EEA-/Controller-Regeln und Expo-Terms einschließlich SCC dokumentiert.
- [x] **Datenflüsse im Projekt zugeordnet:** PostgreSQL bei Supabase, Auth0-SSO, Cloud Run/Logging und vorbereiteter Löschjob; Google Routes/Elevation/Places, native Karten, OpenFreeMap, direkte OSM-Rastertiles und Expo-Updates. Resend versendet die Konto-E-Mails von Supabase Auth. GitHub Pages und STRATO bleiben als separate Website-/Domain-/Maildienste abgegrenzt.
- [x] **Vertiefter Abgleich:** Management-API-Tokens sind von der M2M-Tokenquote ausgenommen; Routes-Fieldmask enthält keine verbotenen description/steps-Felder; Places wurde nachweislich erst am 5. April 2026 im Repository ergänzt. Die [Vertiefung](provider-contracts-free.md#vertiefung-bereits-selbst-klärbare-technische-und-vertragliche-punkte) trennt diese geklärten Punkte von Konto-/Deploymentnachweisen und noch nötiger Cache-Löschung.
- [ ] **Supabase-Kontozuordnung sichern.** Für ein direkt registriertes Free-Konto sehen die Standard-Terms § 7(b) die Einbeziehung des DPA vor; DPA § 12.2 ersetzt die zusätzliche SCC-Unterschrift. Standardvertragspartner ist Supabase Pte. Ltd., Singapur; US-Support/Betrieb und London/UK separat berücksichtigen. Nur direkte Registrierung bzw. Marketplace-/Sondervertrag und geltenden Dokumentstand intern zuordnen; keinen pauschalen neuen DPA oder Pro-Tarif verlangen.
- [x] **Auth0-Free-Frage beantwortet.** Laut Betreiberantwort des Okta Privacy Teams ist der Standard-DPA für Free Self-Service ausgeschlossen. Zielentscheidung Supabase Auth Free dokumentiert. Die technische Migration bleibt offen.
- [ ] **Google-Cloud-Kontozuordnung sichern.** Der aktuelle Standardvertrag § 5.2 bezieht den CDPA bereits ein. Ein zusätzlicher Opt-in ist [nur bei fehlender Einbeziehung](https://support.google.com/cloud/answer/6329727?hl=en) nötig. Billing-Standort, Direkt-/Sondervertrag und normales Free Tier bzw. Trial-/gegebenenfalls Starter-Modell dokumentieren. Bei deutschem Billing-Standort gilt nach der öffentlichen Entitätenliste grundsätzlich Google Cloud EMEA Limited. Primärregion Belgien allein beweist diese Vertragspartei nicht.
- [ ] **Maps-Vertrag und Code-Nutzung abgleichen.** Billing-Land und mögliche Bestandsausnahme für vor dem 8. Juli 2025 unverändert bestehende Integrationen prüfen. Cloud-CDPA ersetzt die Maps-Controller-Regeln nicht. Die [dokumentierten Codebefunde](provider-contracts-free.md#google-maps-eigener-vertrag-und-konkrete-nutzungsfragen-im-code) zu sieben Tagen Places-Cache mit Namen/Adressen, deren Anzeige im Kartenkontext und dauerhaft gespeicherten Routenkoordinaten gegen das tatsächlich geltende Vertragsregime klären; erforderliche Cache-/UI-/Datenanbieteränderungen vor Freigabe umsetzen.
- [ ] **Dashboard-Fakten ergänzen.** Aktive Supabase-Loginanbieter und Resend als SMTP-Dienst (Öffnungs- und Klick-Tracking aus), abweichende Anbieter-/SDK-Einstellungen und tatsächlich aktivierte Analytics-/Crashdienste abgleichen. `expo-insights` wurde entfernt; keine neuen Telemetriepakete ohne Datenschutztext aufnehmen. Direkte OSM-Rastertiles als eigenen Empfänger neben OpenFreeMap aufführen.
- [ ] **Transfertext finalisieren.** Das Vertragsregister liefert die öffentlich belegten Vertragspartner und Garantien. Nach Supabase-Kontozuordnung und bestätigtem Auth-Zielbetrieb `LEGAL_TRANSFER_DETAILS` mit den tatsächlich geltenden Vereinbarungen und einem Weg zu Kopien der Garantien setzen. UK-Angemessenheit für London und zusätzliche Singapore-/US-Verarbeitung getrennt behandeln. Kein Platzhalter oder bloßer Quellenlink als Freigabe.
- [ ] **Impressum prüfen.** Nordpfad Solutions – Tristan Heisecke, Einzelunternehmen, Rotdornweg 12, 23683 Scharbeutz, info@harzer-wander-buddy.de und bestätigte USt-ID DE462683424 sind enthalten. Registerangaben nur bei tatsächlichem Eintrag. Rechtstexte ohne Entwurfswarnung erst nach vollständiger Konfiguration veröffentlichen.
- [ ] **Aufbewahrung und Moderationsbetrieb bestätigen.** Hinterlegte Free-/Standardfristen mit Konto vergleichen: Supabase API-/Datenbanklogs 1 Tag, keine konfigurierten Projektbackups/PITR; Auth-Audit-Aufbewahrung separat prüfen, keine Auth0-Fristen übernehmen; Cloud Logging _Default 30 Tage / _Required 400 Tage. Eigene Backups nach Migrationsexport als zeitlich begrenzte Sicherung behandeln und abweichende Fristen im Text korrigieren. Verantwortlichen für Meldungen, Reaktionszeiten, Begründungen, Rückfragen/Beschwerden und Betroffenenanfragen benennen.

Vertragsunterlagen können bereits wirksam einbezogen sein. „Ungeprüft“ ist kein Nachweis eines fehlenden Vertrags. Private Vertragsunterlagen und Geheimnisse nicht in den öffentlichen PR laden; für Checklisten genügen Datum, Version und der interne Ablageort.

## Checkliste: technische Einrichtung

- [ ] **Staging vorbereiten.** Separates Backend, separate Testdatenbank und geeigneter Test-Tenant. Zwei ausschließlich für diesen Test angelegte SSO-Konten A/B und ein separates Admin-Testkonto verwenden. Lokale Basic-Zugangsdaten aus AGENTS.md sind kein Store-Review-Konto und kein Provider-Löschtest.
- [ ] **Supabase Auth im anderen PR umsetzen.** Den [Migrationsprompt](supabase-auth-migration-prompt.md) verwenden; danach Projekt/Redirects/Loginanbieter/SMTP einrichten, Publishable-Key von Admin-Secrets trennen und laufende Auth0-Löschaufträge berücksichtigen. Kein neues Auth0-M2M als Zielarchitektur einrichten; vorhandene Secrets für ausstehende Altlöschungen erst nach Abschluss entfernen.
- [ ] **Migration auf Staging testen.** Vorher einen geschützten Export/Sicherung nach Betriebsverfahren erstellen. `cd backend/hwb && npm run deploy:postgres` nur mit den richtigen Staging-DB-Secrets ausführen. Tabellen `AccountDeletions` einschließlich `lastAttemptAt`, `UserBlocks`, `ContentReports` und `ExternalUsers.contentRestricted` prüfen. `lastAttemptAt` darf bei bestehenden Aufträgen zunächst leer sein; der Worker verwendet dann `requestedAt` und setzt den Zeitstempel bei jedem Versuch. Bestehende Daten/Berechtigungen erhalten. Keine produktive Datenbank vom Laptop mit unkontrollierten Credentials migrieren.
- [ ] **Supabase-Zugriff neben CAP absichern.** In den Projekteinstellungen prüfen, ob die Data API aktiviert ist und welche Schemas/Rollen Zugriff haben. Die API bleibt CAP; aktuell ist Auth0 implementiert, künftig Supabase Auth. Die Umstellung erzeugt keine automatischen RLS-Policies; CAP-Annotationen schützen keine direkten PostgREST-Zugriffe. Interne Tabellen wie `AccountDeletions`, `ContentReports`, `ExternalUsers`, `GoogleMapsUsage` und private Notizen nicht öffentlich freigeben. Wenn die Data API nicht verwendet wird, deaktivieren oder die App-Tabellen aus exponierten Schemas/Grants entfernen; andernfalls geeignete RLS-/View-/Grant-Regeln separat prüfen. Eigentümerkennungen vor RLS prüfen: bestehende Auth0-Subjects sind keine Supabase-UUIDs; keine pauschalen `auth.uid()`-Policies ohne nachgewiesene Zuordnung. [Supabase: Data API absichern](https://supabase.com/docs/guides/api/securing-your-api).
- [x] **Physische Places-Cachebereinigung implementiert.** Der vorhandene Worker/Cloud Run Job löscht abgelaufene Cachezeilen und ungültige Einträge ohne Ablaufzeit vor den Provideraufrufen. Tests prüfen nie erneut angefragte alte Einträge, unveränderte frische Einträge, idempotente Wiederholung und Providerfehler. Keine zusätzliche Schema-Migration für diesen Fix nötig.
- [ ] **Maps-Aufbewahrung auf Staging abnehmen.** Alten, nicht erneut abgefragten Places-Cacheeintrag vorbereiten, echten Scheduler auslösen und physische Entfernung in der Datenbank prüfen; frischen Eintrag erhalten. Erlaubte Cachefelder unabhängig davon festlegen. Für gespeicherte Google-Routenkoordinaten in `TravelTimes` bleiben Herkunft/Zeitstempel und zulässige Erneuerungs-/Löschfristen umzusetzen.
- [ ] **Backend nach Auth-Migration konfigurieren.** `CDS_ENV=production`, bestehende PostgreSQL-Verbindung (Variablen und Reihenfolge: `backend/hwb/README.md`, Abschnitt „Database“), tatsächlich implementierte Supabase-Projekt-/JWT-/Admin-Konfiguration und `LEGAL_TRANSFER_DETAILS` setzen. Die konkreten neuen Variablennamen muss der Implementierungs-PR in `sample.env` belegen. `MOBILE_CORS_ORIGINS` auf Web-Origins wie `https://app.harzer-wander-buddy.de` begrenzen, ohne Pfad/Wildcard. `LEGAL_AUTH_RETENTION` ersetzt den alten rechtlichen Auth0-Override; keine alten Auth0-Overrides ungeprüft weiterverwenden.
- [ ] **Tägliche Admin-E-Mail einrichten.** `ADMIN_DIGEST_SECRET` in Cloud Run setzen und den Zeitauslöser für 20 Uhr (Europe/Berlin) anlegen, siehe [Tägliche E-Mail an die Admins](content-moderation.md#tägliche-e-mail-an-die-admins).
- [ ] **Löschjob anlegen.** Dasselbe neue Backend-Image als Cloud Run **Job** in europe-west1 deployen. Startbefehl `node`, Argument `util/runAccountDeletionJob.js`, Arbeitsverzeichnis `/usr/src/app`; den HTTP-Startbefehl `node util/startProduction.js` überschreiben. Gleiche bereits migrierte DB und serverseitige Auth-Admin-Secrets (Alt-Auth0-Secrets nur für offene Altaufträge; `RESEND_API_KEY` und `MODERATION_MAIL_FROM` für fällige Moderationsmails) wie der Webserver, `CDS_ENV=production`. Eine Aufgabe, z. B. Timeout 20 Minuten. Der Job führt keine DB-Migration durch. Runtime-Service-Account erhält nur die nötigen Secrets-/Datenbankrechte.
- [ ] **Scheduler einrichten.** Cloud Run Job → Triggers → Add Scheduler Trigger. Z. B. alle 15 Minuten (`*/15 * * * *`), Zeitzone Europe/Berlin. Dedizierter Scheduler-Service-Account mit `roles/run.invoker` nur auf diesem Job. Der Aufruf der Google Run API nutzt OAuth, keinen öffentlichen HTTP-Löschendpoint. [Offizielle Schritte](https://docs.cloud.google.com/run/docs/execute/jobs-on-schedule).

  Bei manueller Einrichtung in Cloud Scheduler: HTTP-Ziel `https://run.googleapis.com/v2/projects/PROJECT_ID/locations/europe-west1/jobs/JOB_NAME:run`, Methode `POST`, Body `{}`, `Content-Type: application/json`, OAuth mit dem dedizierten Scheduler-Service-Account und Scope `https://www.googleapis.com/auth/cloud-platform`. `PROJECT_ID` und `JOB_NAME` durch die eigenen Ressourcen ersetzen. Scheduler-Invoker und Job-Runtime sind getrennte Rollen: Der Invoker benötigt keine Auth-Admin-Secrets, die Job-Runtime benötigt keine Scheduler-Verwaltungsrechte.
- [ ] **Ausführungen überwachen.** Job manuell einmal ausführen und erfolgreiche Ausführung prüfen. Danach Scheduler manuell auslösen und erneut die **Job-Ausführung** prüfen; erfolgreicher Scheduler-Dispatch alleine genügt nicht. Alarm auf fehlgeschlagene Jobs und überfällige Queue-Einträge einrichten; Namen/IDs/Token nicht in Alarmmeldungen veröffentlichen. Rückstau beachten: maximal 20 Löschungen pro Jobdurchlauf. Die [Löschfristen für Meldungen](content-moderation.md#löschfristen-für-meldungen-und-blockierungen) setzt bereits der Webcontainer um; sie hängen nicht von diesem Job ab.
- [ ] **Bestätigung setzen.** Erst nach tatsächlichem Scheduler-/Retry-Test `ACCOUNT_DELETION_SCHEDULER_CONFIRMED=true` setzen. Danach mit den echten Konfigurationswerten `npm run check:legal-release --prefix backend/hwb` ausführen. Der Check ersetzt keine Prüfung des Vertragsinhalts, der IAM-Rechte oder des laufenden Jobs.
- [ ] **Produktionsmigration planen.** Nach Staging-Abnahme Migration/Deployment im bestehenden Release-Verfahren planen, zusätzliche Sicherung mit Löschfrist erstellen und Wiederherstellungsverfahren festlegen: gelöschte Konten dürfen nach Restore nicht wieder aufleben. Native App und Backend-API zusammen versionieren; alten Clients weiterhin erforderliche Backendfunktionen bereitstellen.

## Checkliste: automatische Prüfung

Vom Repositoryroot, nach `npm ci` in App und Backend:

```sh
npm test --prefix app -- --config jest.config.js --runInBand
npm test --prefix backend/hwb
(cd app && npx tsc --noEmit)
npm run lint --prefix app
(cd app && EXPO_PUBLIC_BACKEND_URL=https://app.harzer-wander-buddy.de EXPO_PUBLIC_AUTH_MODE=sso npx expo export --platform web --clear)
```

- [ ] CI auf dem aktuellen PR-Commit grün: App-Tests, Backend-Tests, TypeScript und bestehende Repositoryprüfungen.
- [ ] Web-Export mit Produktionsziel erfolgreich; Native-Konfiguration enthält keine unbeabsichtigten Kamera-/Mikrofon-/Hintergrundstandort-/breiten Medienberechtigungen.
- [ ] Release-Konfigurationscheck mit produktiver Konfiguration erfolgreich. Ohne Provider-Secrets/Transfertext ist sein Fehlerstatus beabsichtigt; keine Dummy-Werte als Abnahme verwenden.

Lokaler Nachweis vom 29. Oktober 2026 nach Zusammenführung mit `develop`: 234 App-Tests (44 Suites), 40 Backend-Tests und 31 Release-Automationstests erfolgreich; TypeScript ohne Fehler, Lint mit zwei bestehenden Warnungen und erfolgreicher Produktions-Web-Export. Der PostgreSQL-Dialekt des Schemas kompiliert. Reale Staging-/Provider-/Scheduler-/Native-Abnahmen bleiben offen.

## Checkliste: manuelle Tests auf Staging

Für jeden Test Datum, Plattform/Build und Ergebnis im PR ergänzen. Zwei Konten A/B anlegen; für A Profilfoto, Notiz, mehrere Stempelbesuche, Tour, Freundschaft und offene Anfrage vorbereiten. B erhält eigene unabhängige Testdaten.

- [ ] **Gast und Rechtstexte:** Ohne Anmeldung `/legal/impressum`, `/legal/datenschutz`, `/legal/nutzungshinweise`, `/legal/konto-loeschen` und `/legal/content` aufrufen. HTTP 200, richtiger Betreiber/USt-ID, verständliche App-spezifische Datenarten. Nach vollständiger Konfiguration `ready=true`, kein Entwurfsbanner. Login, Onboarding und Gastprofil verlinken die Texte.
- [ ] **Export:** Mit A „Profil → Konto und Datenschutz → Meine Daten exportieren“. Web: JSON-Datei herunterladen; iOS/Android: Teilen öffnen und Ausgabe auf Vollständigkeit prüfen (große Exporte mit Foto besonders prüfen). A-Daten inklusive Bilddaten vorhanden; keine B-Notizen, fremden Bilder oder unberechtigten Inhalte. JSON öffnen/validieren. Fremd- und anonyme API-Aufrufe abweisen; vollständige Tabellen-CSV nur Admin.
- [ ] **Berechtigungen:** Standort verweigern und ohne Standort weitergehen; Orte weiterhin manuell auswählen. Profilfoto über Systemwähler auswählen/abbrechen. Kein Mikrofon-/Kamera-/Dauerstandortdialog. B darf private Notizen, fremde Löschaufträge oder Admin-Meldelisten nicht lesen. Urheber/Freundschaftsstatus nicht durch manipulierte Clientdaten übernehmen.
- [ ] **Bestätigung und Fehler:** Löschung ist ohne exaktes „LÖSCHEN“ deaktiviert. Offline deaktiviert. In Staging fehlende Provider-Konfiguration testen: Löschung mit Fehler abbrechen, A-Daten und Anmeldung erhalten. Kein bloßes lokales Logout als Lösch-Erfolg.
- [ ] **Vollständige Löschung:** Mit Wegwerf-Konto A bestätigen. Prüfen: Profil/Bild, Stempelbesuche, Notizen, Touren/Join-Daten, Freundschaften/Anfragen und weitere persönliche Daten aus aktiver DB entfernt; B-Daten erhalten. Supabase-Auth-Nutzer nach Verarbeitung entfernt, `pendingSubject` geleert und `completedAt` gesetzt. App meldet ab und entfernt persönlichen Cache dieses Geräts.
- [ ] **Token und Synchronisation:** Einen vor Löschung ausgegebenen A-Token weiterverwenden bzw. alten Client synchronisieren: geschützte API abgewiesen; Profil nicht neu angelegt. Zweites Gerät online schalten und Anmeldung/Sync prüfen. Offline-Kopien auf anderen Geräten sind nicht aus der Ferne löschbar; Datenschutzhinweis muss das erklären.
- [ ] **Provider-Ausfall und Retry:** Nur auf Staging die korrekt gesetzte M2M-Konfiguration vorübergehend mit ungültigem Test-Secret betreiben (nicht komplett entfernen). A löschen: App-Daten entfernt, Providerauftrag bleibt gespeichert. Job schlägt fehl. Korrektes Secret wiederherstellen, **Scheduler** ausführen: Providerlöschung abgeschlossen und Queue bereinigt, ohne erneutes Zutun des Nutzers. Nur Testkonten verwenden.
- [ ] **Job-Betrieb:** Leere Queue → Exit 0; Providerfehler/offene Queue → Exit 1. Wiederholung bei bereits gelöschtem Supabase-Auth-Nutzer ist erfolgreich. Mehr als 20 Aufträge mit dauerhaft scheiternden frühen Einträgen vorbereiten: spätere gesunde Aufträge müssen trotzdem verarbeitet werden; `lastAttemptAt` wird aktualisiert. Nach 30 Tagen abgeschlossene Hashmarker bereinigen; 24h alte Routing-Anfragen und abgelaufene Places-Cachezeilen bereinigen (in Testdatenbank Zeiten simulieren). Alarmierung mit absichtlich fehlschlagendem Testjob prüfen.
- [ ] **Melden/Blockieren:** A meldet B mit nachvollziehbarem Text. A blockiert B: Profile/Touren ausgeblendet, neue Freundschafts-/Gruppenaktionen abgewiesen, Blockierung verwaltbar. Nach Entblocken normale Sichtbarkeit; gelöschte Freundschaften nicht unbeabsichtigt wiederherstellen.
- [ ] **Vorabprüfung (siehe `docs/content-moderation.md`):** A speichert einen Namen mit unzulässigem Begriff: abgewiesen. A wählt ein neues Profilbild: B sieht weiter das alte Bild (oder keines) und erhält beim direkten Abruf der Bilddatei HTTP 404; A sieht das neue Bild. Admin gibt frei: B sieht und lädt das neue Bild. Admin lehnt ab: Datei gelöscht, B sieht sie nie. Neues OAuth-Konto mit Anbieterbild landet in der Warteschlange, nach „Kein Bild“ nicht erneut. Nach der Migration laden bestehende Profilbilder für andere wieder. Verantwortlichen Admin und Vertretung für die tägliche Prüfung benennen.
- [ ] **Admin-Moderation:** Nur Admin sieht Meldungen und kann Inhalte entfernen/Veröffentlichung einschränken. Profilbild und betroffene Namen bereinigt; moderierte Bilder werden nicht durch neue Auth-Synchronisation wiederhergestellt. Vorher von B abgerufenes A-Bild nach Moderation oder A-Löschung erneut abrufen: HTTP 404, auch bei einer anderen Backend-Instanz. Normale Nutzer haben keinen Zugriff auf die Moderation.
- [ ] **Web/native Alltag:** iOS und Android auf echten Preview-/Release-Builds: Login/Logout, SSO-Redirect, Deep Links, Profil, Karten, Export, Löschung und Moderationszugang testen. Kleine/große Textgröße, VoiceOver/TalkBack, Tastatur und Tablet prüfen. Release zeigt weder localhost noch Basic-Testauthentifizierung.

## Checkliste: Premium vor dem Einschalten

Premium ist im Code vorhanden und ausgeschaltet. Einrichtung und Verhalten beschreibt [revenuecat.md](revenuecat.md). Reihenfolge einhalten; `PREMIUM_ENABLED=true` ist der letzte Schritt.

- [ ] **Rechtliches klären** (eigene Aufgabe): die in [revenuecat.md](revenuecat.md#was-rechtlich-noch-fehlt) genannten Texte und Angaben.
- [ ] **Preise beschließen.** 7,99 € pro Jahr und 2,99 € für 14 Tage sind weiterhin Vorschläge.
- [ ] **Store-Verträge:** Vertrag für bezahlte Apps, Bank- und Steuerangaben in App Store Connect; Zahlungsprofil in der Play Console.
- [ ] **Produkte anlegen** bei Apple und Google und mit RevenueCat verbinden, mit zwei getrennten Entitlements `premium` und `vacation_pass`.
- [ ] **Schlüssel setzen:** öffentliche SDK-Schlüssel in der EAS-Umgebung, V2-Schlüssel und Projekt-ID nur im Backend.
- [ ] **Neue native Builds** für iOS und Android erstellen. Das Kauf-SDK ist nativ, ein OTA-Update reicht nicht.
- [ ] **Auf Staging mit Sandbox-Käufen prüfen:** die Liste in [revenuecat.md](revenuecat.md#vor-dem-einschalten-prüfen).
- [ ] **Store-Angaben ergänzen:** Käufe in den Privacy Labels und in Data Safety, Abo-Angaben im Store-Text, Weg zu Premium in den Review Notes.
- [ ] **Einschalten:** `PREMIUM_ENABLED=true` in Cloud Run. Ausschalten stellt sofort das bisherige Verhalten her.

## Checkliste: Store und Produktionsfreigabe

- [ ] **Neue native Builds** erstellen, weil Berechtigungen/Native-Dependencies verändert sind; OTA allein genügt nicht. Android zuerst über den [geschlossenen Test bei Google Play](releases.md#android-testrelease-bei-google-play) prüfen. Produktions-EAS-Umgebung auf `EXPO_PUBLIC_BACKEND_URL=https://app.harzer-wander-buddy.de` und SSO prüfen. Android-Maps-Key passend zum Paket/Signatur beschränken. Release Please verwaltet Versionsbumps.
- [ ] **Apple Privacy Labels / Google Data Safety** anhand tatsächlicher Datenflüsse und SDKs ausfüllen: Konto-/Kontakt-/Nutzerkennungen, Profilbilder/Inhalte, Stempel-/Tourendaten, Standort und technische Daten. Export/Löschung/Limits korrekt darstellen. „Kein Tracking“ nur nach SDK-/Buildprüfung angeben.
- [ ] **Store-URLs:** App-Datenschutz `https://app.harzer-wander-buddy.de/legal/datenschutz`; Google-Play-Löschseite `https://app.harzer-wander-buddy.de/legal/konto-loeschen`. Öffentlich ohne Login erreichbar. Supportkontakt und EU-Händlerangaben für Nordpfad Solutions – Tristan Heisecke verifizieren.
- [ ] **Loginangebot prüfen:** Bei Drittanbieter-/Social-Login Apples Guideline 4.8 samt Ausnahmen prüfen. Falls Sign in with Apple erforderlich/angeboten: implementieren und Tokenwiderruf bei Kontolöschung testen. Supabase-Auth-Löschung alleine widerruft keine Apple-Autorisierung.
- [ ] **Review vorbereiten:** Separates dauerhaft funktionsfähiges Review-Konto in einer geeigneten Umgebung, Login-/Lösch-/Meldewege in Review Notes erklären. Kein lokales Basic-Testpasswort als produktiven Zugang einstellen. Backend verfügbar halten, keine Entwurfs-/Placeholdertexte in der eingereichten Version.
- [ ] **Produktions-Smoke-Test und Belege** erst nach echtem Deployment, nur mit eigens angelegten Testkonten. Öffentliche Texte, Export, Providerlöschung und Scheduler prüfen. Danach PR zur Prüfung freigeben und Veröffentlichung nach Repository-Gitflow durchführen.

Store-Quellen: [Apple Guidelines](https://developer.apple.com/app-store/review/guidelines/), [Apple Kontolöschung](https://developer.apple.com/support/offering-account-deletion-in-your-app/), [Google Play Kontolöschung](https://support.google.com/googleplay/android-developer/answer/13327111), [Apple Privacy Details](https://developer.apple.com/app-store/app-privacy-details/), [Apple EU-Händlerstatus](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements).

## Erneuter Integrationsabgleich

Historischer Teststand vor der Umstellung der Freigabeprüfung — Aktuelles develop `7513b1b` integriert. Datenschutz-/Moderations-APIs und native Offline-Besuchs-/Notiz-APIs bleiben erhalten. 373 App-Tests in 66 Suites und 54 Backend-Tests bestanden; TypeScript, gezieltes ESLint, PostgreSQL-Schemakompilierung und vollständiger Basic-Webexport erfolgreich. `check:legal-release` blockiert weiterhin erwartungsgemäß an Auth-Migration, Transferangaben, Scheduler-Verifikation, Provider-Löschkonfiguration und CORS-Allowlist.

Lesende Prüfung des verbundenen Supabase-Zugangs: ein gesundes Projekt in eu-west-2, keine Entwicklungsbranches, Security Advisor ohne Befunde. Das beweist weder eine isolierte Staging-Umgebung noch SMTP, Migration/Restore oder die tatsächliche Providerlöschung. Kein Hosted-Schema, Konto, Vertrag oder Scheduler wurde verändert. #119 muss die technische Migration und die weiterhin offenen Abnahmen gesondert nachweisen.

**Ergänzung der genaueren Prüfung:** Der leere Security-Advisor-Befund wird durch die Rechteprüfung relativiert: 15 öffentliche CAP-Tabellen ohne RLS, jeweils SELECT/INSERT/UPDATE/DELETE für anon und authenticated. [Konkreter Befund und lokal geprüfte Absicherungsvorlage](data-api-access-review.md). Vor Veröffentlichung beheben und mit der tatsächlichen Runtime-Rolle abnehmen; Hosted-Rechte wurden nicht verändert.
