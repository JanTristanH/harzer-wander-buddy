# Entscheidungen zu PR #119

## Isoliertes Staging

Der Betreiber hat ein separates Supabase-Projekt genehmigt. `hwb-staging` ist in
`eu-west-2` aktiv. Supabase Branching scheiterte am Tarif (HTTP 402). Für die
Abnahme wurden ein lokaler Web-/CAP-Prozess und das gehostete Staging-Projekt
verwendet. CAP lief mit einer eigenen PostgreSQL-Runtime-Rolle und verifizierte
Zertifikatskette und Hostname des Session-Poolers.

Die Site URL ist `http://localhost:4004/app/rnweb/`. Die Redirect-Allowlist
enthält den genauen Web-Callback `http://localhost:4004/app/rnweb/auth/callback`
und den nativen Callback `harzerwanderbuddyapp://auth/callback`. Supabase
veröffentlicht einen ES256-Schlüssel. Die JWT-Laufzeit beträgt höchstens eine
Stunde, E-Mail-Bestätigung ist aktiv. Der Betreiber hat Google für eine spätere
Abnahme vorgesehen.

Die Data API wurde im separaten Projekt deaktiviert. Das CAP-Schema wurde leer
aufgebaut. PostgreSQL bestätigte RLS auf 23 Tabellen und entzogene Datenrechte
für `anon` und `authenticated` auf sämtlichen 23 Tabellen und 30 Views.
Der HTTP-Probezugriff auf eine CAP-Relation über PostgREST antwortete ohne und mit
Sitzung mit HTTP 503. Die Konfiguration und die SQL-Rechte wurden gesondert geprüft.

## Session-Rolle und Integration

Der Supabase-Schema-Owner kann die benötigten Spalten aus `auth.sessions` lesen.
Die USAGE-Berechtigung für das Supabase-eigene `auth`-Schema ist für den Owner
nicht delegierbar. CAP prüft die Session deshalb über
`hwb_private.has_supabase_session(uuid, uuid)`. Die Funktion gibt ausschließlich
zurück, ob das konkrete Benutzer- und Sitzungspaar gültig ist. Sie verwendet einen
festen Suchpfad. Die CAP-Runtime-Rolle besitzt weder Tabellen-Ownership noch
BYPASSRLS. Beide Clientrollen haben weder Schema-USAGE noch EXECUTE auf dem
Session-Check. Die Installation liegt in
[`installSupabaseSessionCheck.sql`](../../backend/hwb/util/installSupabaseSessionCheck.sql).

`develop` einschließlich des Squashs von #63 (`d92b931`) ist integriert.
Profilabzeichen, Stempelmeldungen und die Bereinigung von Zuordnungen an gemeinsamen
Katalogeinträgen aus #63 sind mit dem Supabase-Mapping, der Löschwarteschlange und
dem Schutz vor parallelen Schreibzugriffen verbunden. Die Tourenautomatik verwendet die
aktuellen Touren- und Katalogdaten aus `develop`. Geblockte Konten fließen weder
in die Tourenplanung noch in die Gruppenstatistik ein. Profilnavigation, Themenhefte,
Kontodatenschutz und Rechtstexte sind im integrierten Stand erreichbar.

## Staging-Abnahme nach dem Squash von #63

- Reguläre synthetische Anmeldung bei Supabase und CAP-Profilabruf erfolgreich
  (HTTP 200). Ohne Anmeldung und nach globalem Logout antwortet CAP mit HTTP 401.
- Im exportierten Web-Client waren die Passwortanmeldung und der echte
  Recovery-Callback erfolgreich. Supabase löste den PKCE-Code ein (HTTP 200),
  CAP lieferte das Profil (HTTP 200), die App zeigte das Passwortformular und
  entfernte den Callback-Code aus der URL. Supabase speicherte das neue Passwort
  (HTTP 200) und eine frische Browser-Anmeldung damit lud das CAP-Profil.
  Ein auf das synthetische Konto
  begrenzter, danach deaktivierter Mail-Hook fing den Testlink in Staging ab.
  Der temporäre Hook-Code, der Testlink sowie Auth-Konto und CAP-Profil wurden entfernt.
  Custom SMTP, Google und der native Callback haben eine eigene Abnahme.
- Mit zwei synthetischen Konten geprüft. CAP meldete für das verknüpfte Konto
  die interne Testkennung. Der Export enthielt nur das eigene Profil, Abzeichen,
  die eigenen Notizen und Meldungen sowie die unveränderten Bildbytes.
- Eine falsche Löschbestätigung ergab HTTP 400. Die bestätigte CAP-Löschung
  ergab HTTP 200 und löschte die eigenen Testdaten. Die fremden Testdaten
  blieben erhalten. Fremde Meldungen und gemeinsame Katalogeinträge blieben
  bestehen, während die Zuordnungen zur gelöschten Identität entfernt wurden.
- CAP lehnte das alte Token mit HTTP 401 ab. Der Warteschlangeneintrag wurde
  als Supabase-Auftrag verbucht, verarbeitet und ohne Nutzerkennung abgeschlossen.
  Das Mapping war widerrufen, Supabase Admin meldete HTTP 404 für das gelöschte
  Auth-Konto und eine Neuanmeldung scheiterte. Das zweite Auth-Konto blieb
  erhalten. Der eigenständige Löschjob lief anschließend mit leerer Warteschlange.
- Die Profilansicht zeigte Themenhefte, Kontodatenschutz und Rechtliches
  gemeinsam. [Screenshot des synthetischen Profils](../screenshots/supabase-staging-profile.png).
- 463 App-Tests, 124 Backend-Tests, 48 Release-Tests, zwei OTA-/Fingerprint-Tests,
  TypeScript und PostgreSQL-Schemakompilierung erfolgreich.

## Merge nach develop und Produktionsrollout

Für den Squash nach `develop` gelten die Integration von #63, die obige
Staging-Abnahme und grüne GitHub-CI für den endgültigen PR-Head. Google wurde
vom Betreiber ausdrücklich zur späteren Abnahme freigegeben.

Vor der Freigabe nach `main` sind die produktive Provider-/CAP-Konfiguration,
der Zugang zur privaten Session-Funktion und die Data-API-Isolation zu belegen.
Hinzu kommen die native Abnahme, Custom SMTP samt Zustelltest, die verifizierte
Ausführung des Cloud Run Jobs per Scheduler, Backup/Restore, die geprüfte
Bestandskontenzuordnung sowie die Betriebs- und Rechtsnachweise. Details stehen
im [Migrations-Runbook](../supabase-auth-migration.md).
`npm run check:legal-release` bleibt durch `SUPABASE_AUTH_MIGRATION` gesperrt.
Diese Prüfung muss vor der Freigabe nach `main` separat durchgeführt werden.
