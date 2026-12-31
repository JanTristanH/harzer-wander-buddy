# Gitflow und Releases

## Einmalige Einrichtung

- Repository-Secret `RELEASE_PLEASE_TOKEN`: Token eines Release-Bots mit Zugriff auf
  dieses Repository, Contents und Pull requests (write), Issues (write für Labels).
  Bei Fine-grained Tokens zusätzlich Workflows (write), falls ein Release-PR durch
  seine Historie Workflowänderungen enthält. Alternativ den Workflow auf einen
  GitHub-App-Installationstoken umstellen. Nicht durch `GITHUB_TOKEN` ersetzen:
  damit starten auf automatisch erstellten PRs keine CI-Prüfungen.
- `EXPO_TOKEN` als Repository-Secret hinterlegen. EAS-Projekt und native Signierung
  für Android und iOS einmal interaktiv einrichten, bevor CI Builds anfordert.
- EAS-Umgebungen `preview` und `production` samt Maps-Key und Auth-Konfiguration
  pflegen. Preview nutzt derzeit ebenfalls das Produktionsbackend; ein separates
  Staging-Backend benötigt eine eigene URL und Infrastruktur.
- In GitHub `main` und `develop` schützen: PRs, App Jest tests, Backend CAP tests
  und Conventional Commit PR title sowie Release automation tests als Pflichtprüfungen; Force-Push deaktivieren.
- GitHub muss Actions das Erstellen von PRs erlauben. Das GitHub-Environment
  `production` kann für Produktionsbuilds Reviewer verlangen.

## Native Builds über GitHub Actions

Unter **Actions → Native Build → Run workflow** den Branch, die Plattform
(`android`, `ios`, `all`) und das Profil (`preview`, `production`) wählen.
Der Workflow baut genau den ausgewählten Branch/Commit nach erfolgreichen
App-Tests auf EAS. Er ist unabhängig vom Release-Token nutzbar; dafür reicht
`EXPO_TOKEN`. Auf der GitHub-Actions-Seite erscheint der manuelle Workflow erst,
wenn die Workflowdatei auch im Default-Branch `main` vorhanden ist.

Standard ist Android/Preview mit Warten auf das Build-Ergebnis. Android-Preview
liefert ein installierbares APK; Production ist für Store-Binaries vorgesehen.
Bei iOS-Preview brauchen Geräte ein passendes Ad-hoc-Provisioning-Profil.
Mit aktivem Warten schlägt der Job auch bei einem EAS-Buildfehler fehl. Ohne
Warten bestätigt ein grüner Job nur die Annahme der Aufträge. Das Beenden eines
GitHub-Jobs stoppt bereits gestartete EAS-Builds nicht automatisch.
Buildstatus, Logs und Installationslinks stehen im EAS-Schritt. Nur mit der
Option `play_closed_test` lädt der Workflow den Build in den
[geschlossenen Test bei Google Play](#android-testrelease-bei-google-play), nur mit
`testflight` zu [TestFlight](#ios-testrelease-bei-testflight). Das GitHub-Environment des gewählten
Profils kann zusätzliche Freigaberegeln enthalten.

Android-Production baut mit R8-Code- und Ressourcenoptimierung. Die zum AAB gehörende `mapping.txt` lässt sich
in EAS aus den zusätzlichen Artefakten desselben Builds herunterladen. Falls
Play die eingebettete Zuordnung nicht erkennt, lade dort diese Datei für
denselben Versionscode hoch. Prüfe vor dem Store-Release Anmeldung, Karten
und Stempelheft-Scan mit dem über Play installierten Build.

### Android-Testrelease bei Google Play

Ein Build wird einmal hochgeladen, im geschlossenen Test „Alpha“ geprüft und danach
unverändert in die nächste Stufe übernommen. Für die Produktion wird nicht neu gebaut.

1. Release bis einschließlich Merge nach `main` durchführen (siehe
   [unten](#release-vorbereiten-und-freigeben)). Google liefert dabei das Backend aus.
2. **Actions → Native Build → Run workflow**: Branch `main`, Plattform `android`,
   Profil `production`, **`play_closed_test` einschalten**. Der Workflow bricht vor dem
   Build ab, wenn eine Auswahl nicht passt oder der Google-Cloud-Build des Backends
   für genau diesen Commit nicht erfolgreich abgeschlossen ist. Er wartet immer auf
   Build und Upload. Grün heißt: Google Play hat das Release angenommen.
3. Die Version geht ohne weiteren Klick an die Tester des geschlossenen Tests, sobald
   Google sie geprüft hat; das kann dauern. Über den Testlink aus Play installieren und Anmeldung, Karten und Stempelheft-Scan prüfen.
4. In der Play Console das geprüfte Release unter **Geschlossener Test** mit
   **Release hochstufen** (Promote release) in den offenen Test bzw. die Produktion
   übernehmen. Alternativ dort ein Release anlegen und das
   Bundle **aus der Bibliothek hinzufügen**. Das bleibt immer ein bewusster Schritt von Hand.

Scheitert nur der Upload, den Workflow nicht neu starten, denn er würde neu bauen.
Stattdessen den fertigen Build über seine EAS-Build-ID einreichen. Backend-Stand und
Build vorher selbst prüfen, dieser Weg hat keine der Sperren aus dem Workflow:

```bash
cd app
npx eas-cli@latest submit --platform android --profile production --id <BUILD-ID>
```

`submit.production` in `eas.json` zeigt absichtlich auf den Track `alpha` (geschlossener Test). Auch ein
lokales `eas submit` landet damit nicht in der Produktion. Die eigentliche Sperre ist
das Dienstkonto, das in Play nur Testtracks bedienen darf.

Der interne Test wird von der CI nicht beliefert. Wer dort eingetragen ist, erhält
nur Versionen aus diesem Track; für neue Versionen den internen Test verlassen.

#### Einmalig einrichten

In der Play Console (nur mit Konto-Zugang möglich):

1. App mit dem Paketnamen `de.nordpfadsolutions.harzerwanderbuddy` anlegen, falls noch
   nicht vorhanden, und Play App Signing akzeptieren. Unter **App-Bundle-Explorer**
   prüfen, ob schon ein Bundle vorhanden ist. Falls nicht, das erste `.aab` aus EAS von
   Hand in den geschlossenen Test laden. Expo beschreibt den ersten Upload inzwischen auch per
   `eas submit`; von Hand fallen fehlende Pflichtangaben aber sofort auf.
2. Unter **Testen → Geschlossener Test → Alpha** eine Testerliste und die Länder
   festlegen und den Testlink verteilen.
3. Offene Pflichtangaben im Dashboard erledigen. Solange die App dort noch als Entwurf
   gilt, kann Google freigegebene Releases über die API ablehnen.
4. Unter **Nutzer und Berechtigungen** die E-Mail-Adresse des Dienstkontos einladen.
   Keine Kontoberechtigungen vergeben. Unter **App-Berechtigungen** nur diese App und nur
   „App-Informationen ansehen (Lesezugriff)“ und „Apps in Test-Tracks veröffentlichen“
   wählen. Expos Anleitung nennt zusätzlich die Produktionsfreigabe; diese **nicht** vergeben.
5. Bei einem privaten Entwicklerkonto, das nach dem 13. November 2023 erstellt wurde,
   verlangt Google vor der Produktion einen geschlossenen Test mit mindestens 12 Personen
   über 14 Tage. Dafür zählt der geschlossene Test, nicht der interne.

In Google Cloud (vor Schritt 4) und EAS:

```bash
gcloud services enable androidpublisher.googleapis.com --project harzer-wander-buddy
gcloud iam service-accounts create play-testtrack-upload \
  --display-name "Google Play Testtrack Upload" --project harzer-wander-buddy
# Schlüssel außerhalb des Repositorys ablegen
gcloud iam service-accounts keys create ~/play-testtrack-upload.json \
  --iam-account play-testtrack-upload@harzer-wander-buddy.iam.gserviceaccount.com
cd app
npx eas-cli@latest credentials --platform android
# Profil production → Google Service Account → Schlüssel für Play Store Submissions hochladen
rm ~/play-testtrack-upload.json
```

Das Dienstkonto braucht keine IAM-Rolle im Google-Cloud-Projekt. Der Schlüssel liegt
bei EAS und nicht als GitHub-Secret: EAS führt den Upload aus und verwaltet bereits die
Signierung. So gelangt der Schlüssel nie auf einen GitHub-Runner, und `EXPO_TOKEN` genügt.
Wer `EXPO_TOKEN` besitzt, kann damit auch einreichen, wegen der Play-Rechte aber nur in Testtracks.

Quellen: [EAS Submit für Android](https://docs.expo.dev/submit/android/),
[Submit-Optionen](https://docs.expo.dev/eas/json/),
[Play-Testtracks](https://support.google.com/googleplay/android-developer/answer/9845334),
[Release erstellen](https://support.google.com/googleplay/android-developer/answer/9859348),
[Play-Berechtigungen](https://support.google.com/googleplay/android-developer/answer/9844686),
[Testpflicht für private Konten](https://support.google.com/googleplay/android-developer/answer/14151465).

### iOS-Testrelease bei TestFlight

1. Release bis einschließlich Merge nach `main` durchführen, wie bei Android.
2. **Actions → Native Build → Run workflow**: Branch `main`, Plattform `ios`,
   Profil `production`, **`testflight` einschalten**. Es gelten dieselben Sperren wie bei
   Android, auch die für das Backend, und der Workflow wartet immer auf Build und Upload.
   Grün heißt: Der Build ist in App Store Connect hochgeladen. Apple verarbeitet ihn danach noch,
   meist einige Minuten.
3. Die Meldung im Lauf zur Gruppe **„Extern“** beachten. Steht dort eine Warnung, den Build in
   App Store Connect unter **TestFlight → Extern → Builds** von Hand hinzufügen und zur
   Beta-Prüfung einreichen.
4. Über TestFlight installieren und Anmeldung, Karten und Stempelheft-Scan prüfen.

Den Upload übernimmt `eas submit`. Interne Gruppen mit automatischer Verteilung erhalten den Build
danach von selbst. Die externe Gruppe **„Extern“** (öffentlicher Link) beliefert `eas submit` nicht.
Das soll der EAS-Workflow `app/.eas/workflows/testflight.yml` über die
[Expo-Verbindungen](#verteilung-an-extern-automatisieren) übernehmen. Externe Tester erhalten
den Build erst, wenn Apple ihn in der Beta-Prüfung freigegeben hat; ausführlich geprüft wird meist
nur der erste Build einer Version. Die Testinformationen (Beschreibung, Kontakt für die Beta-Prüfung)
müssen in App Store Connect vollständig sein, sonst scheitert die externe Verteilung.
Zur App-Store-Prüfung reicht kein Workflow etwas ein und veröffentlicht dort auch nichts.

**Android und iOS in einem Lauf:** Plattform `all` und **beide** Optionen einschalten. `all` mit nur
einer Option bricht ab, damit kein Build ohne Upload liegen bleibt. Scheitert eine
Plattform, kann die andere trotzdem ausgeliefert sein. Dann nur die gescheiterte nachholen.

Scheitert nur der Upload, den Workflow nicht neu starten, denn er würde neu bauen. Stattdessen
den fertigen Build über seine EAS-Build-ID einreichen. Backend-Stand und Build vorher selbst
prüfen, dieser Weg hat keine der Sperren aus dem Workflow:

```bash
cd app
npm ci
npx eas-cli@latest submit --platform ios --profile production --id <BUILD-ID> --non-interactive --wait
```

Liegt der Build schon in App Store Connect und fehlt nur bei „Extern“, ihn nicht erneut
hochladen, sondern dort unter **TestFlight → Extern → Builds** hinzufügen und zur Beta-Prüfung einreichen.

Ist dagegen der Build gescheitert, den Workflow nur für diese Plattform neu starten.

Der App-Store-Connect-API-Schlüssel liegt wie die Signierung bei EAS, die App-ID steht in
`submit.production.ios` in `eas.json`. Weitere GitHub-Secrets sind nicht nötig.

#### Verteilung an „Extern“ automatisieren

Beide Verbindungen sind seit dem 31.12.2026 eingerichtet. Fehlt eine, läuft der Upload trotzdem grün
durch und der Lauf warnt, dass „Extern“ von Hand zu ergänzen ist. Neu anlegen kann sie nur, wer Zugang
zum Expo-Konto hat:

1. **App Store Connect:** [expo.dev](https://expo.dev) → Projekt `harzer-wander-buddy-app` →
   **Project settings → General → Connections** → App Store Connect verbinden, einen
   **Team**-API-Schlüssel wählen (persönliche Schlüssel gehen nicht) und die App `6853268255` auswählen.
2. **GitHub:** im selben Projekt die Seite **GitHub** öffnen, die Expo-GitHub-App für dieses
   Repository installieren, das Repository verbinden und als **Base directory** `/app` eintragen.
3. Prüfen, in `app` nach `npm ci`: `npx eas-cli@latest integrations:asc:status` und
   `npx eas-cli@latest integrations:github:status`.

Danach startet jeder abgeschlossene iOS-Upload den Workflow, auch ein von Hand gestarteter. Er weist
den Build „Extern“ zu und reicht ihn zur Beta-Prüfung ein. Wird die Gruppe in App Store Connect
umbenannt, muss der Name auch in `testflight.yml` geändert werden.

**Verteilung anhalten:** In der EAS-Umgebung `production` die Variable `TESTFLIGHT_EXTERN_PAUSED` mit
dem Wert `true` anlegen, Sichtbarkeit `plaintext`. Der Job wird dann übersprungen und der Build bleibt in App Store
Connect liegen. Interne Gruppen mit automatischer Verteilung erhalten ihn trotzdem. Zum Fortsetzen die
Variable löschen. Übersprungene Builds holt Expo nicht nach: Sie von Hand unter **TestFlight → Extern →
Builds** hinzufügen. Der Schalter wirkt erst, wenn `testflight.yml` in dieser Fassung auf `main` liegt.
Vor dem ersten Einsatz prüfen, dass der Lauf in Expo wirklich als übersprungen erscheint.

Stand der Prüfung (31.12.2026), der automatische Weg ist **noch nicht live getestet**:

- Im kostenlosen Tarif lehnt Expo TestFlight-Jobs mit `build_id` ab und verweist selbst auf
  `asc_build_id`. Das steht nur in der Fehlermeldung, nicht in der Doku. Der frühere Weg über
  `build_id` war vor dem ersten echten Upload nie gelaufen und scheiterte genau daran.
- Für den Auslöser `app_store_connect` nennt die Doku keine Tarifgrenze, sichert ihn für den
  kostenlosen Tarif aber auch nicht zu.
- Dass zusätzlich die GitHub-Verbindung nötig ist, steht dort nicht ausdrücklich. Es ist abgeleitet:
  Expo muss die Workflowdatei aus dem Repository lesen, vermutlich vom Default-Branch `main`.
- Der Auslöser meldet den fertigen Upload, nicht das Ende der Verarbeitung bei Apple. Scheitert der
  Job deshalb, ihn in Expo erneut starten oder den Build von Hand hinzufügen.

Quellen: [EAS Submit für iOS](https://docs.expo.dev/submit/ios/),
[EAS-Job für TestFlight](https://docs.expo.dev/eas/workflows/pre-packaged-jobs/#testflight),
[Auslöser über App Store Connect](https://docs.expo.dev/eas/workflows/get-started/#trigger-workflows-from-app-store-connect-events).

### Expo einmalig vorbereiten

Das Projekt ist in `app.json` bereits mit EAS verbunden; kein neues Projekt
anlegen. Im bestehenden Expo-Konto einen Access Token erstellen und direkt als
Repository-Secret **EXPO_TOKEN** speichern:

**GitHub → Settings → Secrets and variables → Actions → New repository secret**.
Den Token nicht in Dateien oder Chatnachrichten hinterlegen.

Einmal lokal interaktiv anmelden und vorhandene Signierung prüfen/einrichten:

```bash
cd app
npx eas-cli@latest login
npx eas-cli@latest whoami
npx eas-cli@latest project:info
npx eas-cli@latest credentials:configure-build --platform android --profile preview
npx eas-cli@latest credentials:configure-build --platform ios --profile preview
npx eas-cli@latest credentials:configure-build --platform android --profile production
npx eas-cli@latest credentials:configure-build --platform ios --profile production
```

Vorhandene Android-Keystores beibehalten, wenn bereits veröffentlichte Apps
aktualisiert werden. iOS-Geräte für interne Builds bei Bedarf vorher mit
`npx eas-cli@latest device:create` registrieren und das Provisioning-Profil
entsprechend einrichten. CI läuft nichtinteraktiv und kann fehlende
Signierungsentscheidungen nicht selbst abfragen.

In den EAS-Umgebungen `preview` und `production` insbesondere
`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` hinterlegen. Backend-URL und Channels sind in
`eas.json` bereits gesetzt. Die native Signierung wird remote über EAS
verwaltet; dafür sind keine Keystore-/Zertifikatsdateien im Git-Repository nötig.

Danach zuerst einen Android-Preview-Build starten und auf einem Gerät prüfen.
Native Builds werden ausschließlich manuell über **Native Build** gestartet.
Der Release-Workflow veröffentlicht Tags und Release-Notizen und erstellt den
Backmerge-PR; er startet keine Production-App-Builds.

Quellen: [EAS aus CI starten](https://docs.expo.dev/build/building-on-ci/),
[Expo-Tokens](https://docs.expo.dev/accounts/programmatic-access/),
[interne Verteilung](https://docs.expo.dev/build/internal-distribution/).

### Testbuild für einen Wechsel des Supabase-Projekts

Das Profil `umzug` baut eine intern verteilte App gegen ein neues Supabase-Projekt und ein Backend, das noch
nicht live ist. Es nutzt die EAS-Umgebung `development`, denn eigene Umgebungen gibt es nur in bezahlten
Tarifen. `preview` und `production` bleiben unberührt. Der eigene Channel `umzug` verhindert,
dass ein Preview-OTA die Testwerte überschreibt.

1. In der EAS-Umgebung `development` setzen: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
   `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (Web-Client aus
   `app/lib/google-sign-in.ts`), `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` und `EXPO_PUBLIC_BACKEND_URL`.
   Werte nicht ins Repo schreiben.
2. `EXPO_PUBLIC_BACKEND_URL` ist bisher ein gemeinsamer Eintrag für alle drei Umgebungen. Dort nur `development`
   abwählen und dafür einen eigenen Eintrag anlegen, nicht den gemeinsamen Wert ändern. Mit der
   Produktionsadresse bricht der Build ab.
3. In `app`: `npx eas-cli@latest build --platform <android|ios> --profile umzug`. iOS-Geräte vorher registrieren.
4. Die App hat dieselbe Kennung wie die Store-App. Ein Zweitgerät verwenden oder vorher synchronisieren:
   Ist eine Neuinstallation nötig, gehen nicht übertragene Stempel verloren.
5. Nach dem Test die Werte aus `development` entfernen und den gemeinsamen Eintrag wiederherstellen.

## Release vorbereiten und freigeben

1. Feature-PRs nach `develop` mergen und testen. Feature-PRs per Squash mit
   Conventional-Commit-Titel mergen. OTA auf `develop` bleibt manuell über
   **Actions → Expo OTA Update → Run workflow → Branch develop**.
2. Vor der nächsten Vorbereitung `main` per Merge-PR nach `develop` zurückführen.
   Der Workflow prüft, dass der aktuelle main-Stand enthalten ist.
3. **Actions → Prepare Release → Run workflow → Branch develop** starten.
   Die Versionsvorbereitung läuft ausschließlich manuell auf `develop`, führt
   die Tests aus und lässt Release Please einen gemeinsamen Versions-PR nach
   `develop` erstellen oder aktualisieren. Der PR enthält die Komponenten mit
   einer neuen Version. App und CAP behalten ihre eigenen Versionen und Changelogs.
   Zusätzlich legt der Workflow den Freigabe-PR `develop` → `main` als Entwurf an
   oder aktualisiert den vorhandenen PR. Er enthält einen Conventional-Commit-Titel,
   eine Versionsübersicht, die Release Notes, den Link zum offenen Versions-PR
   und den Hinweis auf Merge-Commits.
   Es entstehen noch keine Tags oder GitHub-Releases.
4. Den gemeinsamen Versions-PR einschließlich Changelogs und Lockdateien für
   alle betroffenen Komponenten prüfen und nach `develop` mergen.
   Danach den Stand testen; bis zur Freigabe keine weiteren Features mergen.
5. Der vorbereitete Freigabe-PR wird nach develop-Pushes und erfolgreichen Tests
   automatisch aktualisiert. Sobald der Versions-PR gemergt ist und neue
   Versionen vorliegen, wird er zur Prüfung freigegeben. Änderungen an App-/CAP-
   Dateien nach dem Versionsbump setzen ihn bis zur geprüften Aktualisierung
   zurück auf Entwurf. Zusätzliche eigene PR-Notizen bleiben erhalten.
   Den Freigabe-PR prüfen und per **Merge-Commit** mergen; es gibt keinen Auto-Merge.
   Der Commit enthält bereits die neuen Versionen.
6. Google baut/deployt wie bisher bei Änderungen auf `main`. Es gibt keinen
   nachgelagerten Versionscommit auf main und damit keinen zweiten Docker-Build
   wegen eines Versionsbumps.
7. Der Workflow **Releases** prüft den main-Stand und veröffentlicht die bereits
   vorbereiteten Versionen als `app-vX.Y.Z` / `cap-vX.Y.Z`, mit Notizen aus den
   jeweiligen Changelogs. Er schreibt keine Dateien/Branch-Commits. Veröffentliche
   Vorbereitungs-PRs werden als `autorelease: tagged` markiert, damit Release
   Please anschließend die nächste Version vorbereiten kann.
8. Bei einem App-Release werden keine nativen Builds automatisch gestartet.
   Falls eine neue Runtime oder Store-Binary benötigt wird, **Native Build**
   manuell mit dem gewünschten Profil und Branch `main` starten. Für Google Play
   siehe [Android-Testrelease](#android-testrelease-bei-google-play).
9. Nach erfolgreicher Veröffentlichung erstellt/aktualisiert **Releases**
   automatisch den Backmerge-PR `main` → `develop`, sofern main dort noch nicht
   integriert ist. Der Link steht in der Job-Zusammenfassung. Diesen PR prüfen
   und **per Merge-Commit mergen, nicht squashen**. Es gibt keinen Auto-Merge.
   Dadurch werden die Release-Tags in der develop-Historie erreichbar. Erst dann
   die nächste Release-Vorbereitung starten. Der Backmerge-PR wartet nicht auf
   native EAS-Builds; bei fehlgeschlagener Release-Veröffentlichung wird er
   nicht erzeugt. Er verwendet das vorhandene `RELEASE_PLEASE_TOKEN`, damit
   die normalen PR-Prüfungen starten.

App-Änderungen auf `main` veröffentlichen weiterhin automatisch ein OTA auf
`preview`. Es erfolgen kein automatisches Produktions-OTA und keine automatische
Store-Einreichung. Google-Deployment, OTA und Release-Veröffentlichung laufen
unabhängig voneinander; ein fehlgeschlagener GitHub-Job stoppt Google nicht.

### Vorbereitete Version aktualisieren

Wenn nach einem gemergten Versions-PR noch App- oder CAP-Änderungen auf
`develop` landen, kann die vorbereitete Version vor ihrer Veröffentlichung
aktualisiert werden.

1. Den aktuellen `develop`-Commit ermitteln, der alle Nachträge enthält.
2. In einem PR nach `develop` die Release Notes im Abschnitt der vorbereiteten
   Version in `app/CHANGELOG.md` bzw. `backend/hwb/CHANGELOG.md` ergänzen.
   Unter den Nachträgen pro betroffener Komponente genau eine Zeile
   `<!-- release-refresh: <vollständiger Commit-SHA> -->` ergänzen oder ersetzen.
   Referenziert wird der Commit aus Schritt 1. Manifest, Paketversionen und
   Lockdateien behalten ihre vorbereiteten Versionen.
3. Die Nachträge und den referenzierten Stand gemeinsam prüfen und den PR
   mergen. **Prepare Release** prüft für jede Komponente, ob der Commit auf
   dem zugehörigen Versionsbump aufbaut und die Dateien weiterhin dem
   referenzierten Stand entsprechen. Bei einem gültigen Nachtrag läuft die
   vollständige CI. Erst nach ihrem Erfolg und bei geschlossenen Versions-PRs
   gibt der Workflow den Freigabe-PR zur Prüfung frei.

Weitere Änderungen an der Komponente erfordern einen aktualisierten
Nachtrag. Der Verweis erscheint im Freigabe-PR. Die Release Notes werden
beim Veröffentlichen aus dem Changelog übernommen.

### Wiederholungen und Fehler

- **Prepare Release** erneut auf `develop` starten, um den offenen Versions-PR zu
  aktualisieren. Ist der Versions-PR bereits gemergt, wartet Release Please auf
  die Veröffentlichung aller enthaltenen Versionen. Für zwischenzeitliche
  Änderungen siehe „Vorbereitete Version aktualisieren“.
- **Releases** nur auf `main` starten. Ein erneuter Lauf kann eine unterbrochene
  Veröffentlichung ergänzen. Vorhandene Tags werden nicht verschoben.
- Ein Wiederholungslauf veröffentlicht fehlende Tags/Releases und aktualisiert
  den Backmerge-PR. Native Builds werden dabei nicht gestartet.
- Manifest, package.json und die beiden Versionsfelder der Lockdatei müssen
  zusammenpassen. Neue Versionen ohne passende Changelog-Notizen werden abgelehnt.
- Nachträgliche Features nach dem Versionsbump vermeiden: Die Automatik prüft
  Versionen und Notizen, ersetzt aber keine inhaltliche Release-Abnahme.
- Hotfixes benötigen ebenfalls eine vorbereitete Version vor dem Merge nach
  main. Der Vorbereitungsworkflow unterstützt aktuell `develop`; ein direkter
  Hotfix-Merge nach main deployt weiterhin über Google, erzeugt ohne vorbereitete
  neue Version aber keinen neuen Komponenten-Release.

### Einmaliger Umstieg

Diesen Infrastruktur-PR zuerst nach `develop` und anschließend nach `main`
übernehmen. Erst danach ist **Prepare Release** im Actions-Menü sichtbar.
Die bestehenden Ausgangsversionen ohne Komponenten-Changelog werden dabei
nicht rückwirkend veröffentlicht. Anschließend main zurück nach develop führen
und die erste echte Version mit **Prepare Release** vorbereiten.

## Versionen und OTA-Kompatibilität

- App startet mit `1.5.3`, CAP mit `2.6.0`; das Manifest hält die Startwerte fest.
- Der Bootstrap-Commit ist der main-Stand vor Einführung der Automatik. Historische
  Tags ohne Komponentenpräfix werden nicht als App-/CAP-Releases interpretiert.
  Alte Commits ohne Conventional-Commit-Format erzeugen keinen Versionsbump;
  bei der ersten Vorbereitung die Vorschläge und Changelogs prüfen.
- `app/package.json` ist die Quelle der sichtbaren Expo-Version. `app.config.ts`
  übernimmt sie; `app.json` enthält keine zweite Versionsangabe.
- EAS verwaltet Android-versionCode/iOS-buildNumber remote und erhöht sie bei
  Preview- und Produktionsbuilds. OTA-Veröffentlichungen erhöhen sie nicht.
- `runtimeVersion.policy = fingerprint` trennt native Kompatibilität von SemVer.
  Der Wechsel von appVersion erfordert neue installierte Binaries. Bestehende
  appVersion-Builds erhalten keine neuen fingerprint-Updates. Auch bei späteren
  Fingerprint-Änderungen ist ein neuer nativer Build erforderlich.
- `app/fingerprint.config.js` nimmt mit `ExpoConfigVersions` die App-Version,
  Android-versionCode und iOS-buildNumber vom Fingerprint aus. Reine
  Versionsbumps durch Release Please erzeugen damit keine neue Runtime. Native
  Konfiguration und Abhängigkeiten bleiben Teil der Kompatibilitätsprüfung.
  `app.config.ts` liest die JSON-Dateien als Daten statt über `require()`, damit
  diese nicht zusätzlich unnormalisiert als Config-Plugin-Quellen gehasht werden.
- Die Einführung dieser Fingerprint-Konfiguration erzeugt einmalig eine neue
  Runtime. Nach diesem Release einen neuen Android-Preview-Build von `main`
  erstellen und installieren. Alte APKs (einschließlich 1.7.0) wechseln nicht
  per OTA auf diese Runtime; spätere kompatible OTAs können über Release-
  Versionsgrenzen hinweg empfangen werden.
- Build und OTA müssen dieselben EAS-Umgebungswerte verwenden, insbesondere
  für native Konfiguration wie den Google-Maps-Key.
- Der Abschnitt `extra` der Expo-Konfiguration zählt nicht zum Fingerprint. Er enthält nur Werte für
  JavaScript, etwa Backend- und Supabase-Adresse. Ein OTA kann sie deshalb ändern, etwa beim Wechsel
  des Supabase-Projekts und für den Rückweg. Ein OTA mit falschen Werten erreicht damit aber auch die
  installierten Apps und kann alle abmelden. Vor jedem manuellen OTA die Umgebung prüfen:
  `npx eas-cli@latest env:exec production 'node scripts/check-ota-environment.cjs'`. Das prüft nur die Form;
  Adressen selbst vergleichen. Werte, von denen nativer Code abhängt, nie nur in `extra` ablegen.
- Diese Umstellung ändert die Runtime einmalig. Builds bis 3.1.0 erhalten danach keine OTA-Updates
  aus neuerem Stand und brauchen einen neuen Store-Build.
- Auch `eas.json` zählt zum Fingerprint. Nach einer Änderung dort erreichen OTAs ältere Builds nicht mehr.
- Bei einem manuellen Android-OTA-Update für einen minimierten Production-Build
  `HWB_ANDROID_MINIFY=1` wie im Android-Buildprofil setzen, damit die
  Expo-Konfiguration für den Fingerprint übereinstimmt.

- Expo-SDK- und SAP-CDS-Abhängigkeiten werden separat aktualisiert.

Quelle: [Expo Fingerprint](https://docs.expo.dev/versions/v54.0.0/sdk/fingerprint/).

## Docker

Das Root-Dockerfile verwendet `https://app.harzer-wander-buddy.de` als Standard
für `EXPO_PUBLIC_BACKEND_URL`. Der bestehende Google-Trigger benötigt daher keine
Buildargumente. Andere Umgebungen können die URL per `--build-arg` überschreiben;
ein explizit leerer Wert wird weiterhin abgelehnt. Der Tests-Workflow prüft den
vollständigen Docker-Build ohne Buildargumente auf PRs, `develop` und `main`,
veröffentlicht aber keine Images.

Der Release-Job benötigt `pull-requests: write`, um nach erfolgreicher
Veröffentlichung die Labels der Versions-PRs auf `autorelease: tagged` zu setzen.
Fehlt diese Berechtigung, können Tags/Releases bereits veröffentlicht sein,
während der Job beim Labeln mit HTTP 403 abbricht. Nach Übernahme des Fixes kann
**Releases** auf `main` erneut gestartet werden; vorhandene Tags bleiben erhalten.

Der alte tagbasierte GitHub-Docker-Workflow ist entfernt. Googles vorhandener
main-Trigger bleibt zuständig; seine Konfiguration wird durch diesen PR nicht
geändert. Versionsbumps werden vorab auf develop gemergt und gemeinsam mit den Features
nach main übernommen. Tags und GitHub-Releases ändern main nicht und lösen
daher keinen zusätzlichen branchbasierten Google-Build aus. Deployments erfolgen
weiterhin auf jedem main-Stand, nicht nur beim Erstellen eines CAP-Tags.
