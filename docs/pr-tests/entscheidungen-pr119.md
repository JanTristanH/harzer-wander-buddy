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

`develop` wurde bis `6f8f939` integriert. Die Tourenautomatik verwendet die
aktuellen Touren- und Katalogdaten aus `develop`. Geblockte Konten fließen weder
in die Tourenplanung noch in die Gruppenstatistik ein. Profilnavigation, Themenhefte,
Kontodatenschutz und Rechtstexte sind im integrierten Stand erreichbar.

## Abnahme und Merge

- Reguläre synthetische Anmeldung bei Supabase und CAP-Profilabruf erfolgreich
  (HTTP 200). Ohne Anmeldung und nach globalem Logout antwortet CAP mit HTTP 401.
- Im exportierten Web-Client waren die Passwortanmeldung und der echte
  Recovery-Callback erfolgreich. Supabase löste den PKCE-Code ein (HTTP 200),
  CAP lieferte das Profil (HTTP 200), die App zeigte das Passwortformular und
  entfernte den Callback-Code aus der URL. Ein auf das synthetische Konto
  begrenzter, danach deaktivierter Mail-Hook fing den Testlink in Staging ab.
  Der temporäre Hook-Code, der Testlink sowie Auth-Konto und CAP-Profil wurden entfernt.
  Custom SMTP, Google und der native Callback haben eine eigene Abnahme.
- Die Profilansicht zeigte Themenhefte, Kontodatenschutz und Rechtliches
  gemeinsam. [Screenshot des synthetischen Profils](../screenshots/supabase-staging-profile.png).
- 463 App-Tests, 124 Backend-Tests, 48 Release-Tests, zwei OTA-/Fingerprint-Tests,
  TypeScript und PostgreSQL-Schemakompilierung erfolgreich.
- PR #63 ist die vereinbarte Vorbedingung für den Squash von #119. Nach dem Merge
  von #63 den Diff gegen `develop` prüfen und den endgültigen Head erneut testen.
  Die Produktionsfreigabe bleibt an die gesonderte Abnahme im
  [Migrations-Runbook](../supabase-auth-migration.md) gebunden.
