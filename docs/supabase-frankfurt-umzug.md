# Supabase von London nach Frankfurt umziehen

Für den Regionswechsel ein neues Projekt in `eu-central-1` verwenden. Die
Generalprobe und die spätere Freigabe sind getrennte Termine. Für die Freigabe
einen frischen Stand aus London in ein Ziel ohne Nutzdaten einspielen.

## Vorbereitung

1. Organisation, Tarif, freie Projektplätze, Preis und Speicher prüfen.
   PostgreSQL-Hauptversion, Erweiterungen, Auth-Schema, eigene Rollen, Funktionen,
   Trigger und Storage-Objekte inventarisieren. Einen passenden PostgreSQL-Client
   und direkte Verbindungen oder Session-Pooler mit geprüfter TLS-Kette verwenden.
2. Im Ziel Data API, Registrierung, anonyme Anmeldung, externe Anbieter und
   Versand sperren. Mit öffentlichem Schlüssel die Auth-Einstellungen und einen
   verweigerten REST-Zugriff prüfen. Standardrechte für neue Objekte begrenzen.
   Zugangsdaten im Schlüsselbund oder Secret Manager halten.
3. Für eine Probe nur lokal auf Loopback starten. Vorher Kontolöschungs- und
   Aufbewahrungsjobs, Moderationsmails, Profilbildabgleich, Aufträge nach dem
   Commit und ausgehenden Versand deaktivieren. Die Startpfade in `srv/server.js`,
   `srv/background-tasks.js` und `srv/profile-pictures.js` prüfen.
4. Für den echten Wechsel Schreibzugriffe einschließlich Auth, laufender
   Aufträge und alter App-Versionen anhalten. Aktive Transaktionen auslaufen
   lassen. Zeitpunkt, bisherige Cloud-Run-Revision und Secret-Versionen festhalten.

## Export und Import

Außerhalb des Repos mit `umask 077` und `mktemp -d` arbeiten. Quelle und Ziel
vor jedem Schritt prüfen. Die folgenden Befehle nutzen eine zuvor eingerichtete
libpq-Umgebung für die Quelle. In einer offenen `psql`-Sitzung
`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;` und
`SELECT pg_export_snapshot();` ausführen. Die zurückgegebene Kennung im zweiten
Terminal als `SNAPSHOT` setzen. Die Sitzung bis zum Ende beider Dumps offen halten.

```sh
set -e
pg_dumpall --roles-only --no-role-passwords --database=postgres > roles.sql
pg_dump --snapshot="$SNAPSHOT" --no-owner --no-acl --schema-only \
  -n public -n hwb_private > schema.sql
pg_dump --snapshot="$SNAPSHOT" --no-owner --no-acl --data-only \
  -t auth.users -t auth.identities -t 'public.*' > data.sql
```

Danach die erste Sitzung mit `ROLLBACK;` schließen. Bei Abbruch einen neuen
Snapshot verwenden. Rollen separat prüfen, nur benötigte eigene Rollen anlegen.
Das Ziel verwaltet seine Systemrollen und Auth-Tabellen selbst. Vorab prüfen,
ob weitere Auth-Daten wie MFA-Faktoren benötigt werden. Neue Signaturschlüssel
und erneute Anmeldung einplanen. Storage-Dateien bei Bedarf separat übertragen.

1. Auf das geprüfte Ziel wechseln. Als Schema-Eigentümer mit
   `psql -X -v ON_ERROR_STOP=1` arbeiten. Erweiterungen vorbereiten.
   Bei einem vorhandenen leeren App-Schema alle Tabellen auf null Zeilen prüfen
   und den Schema-Dump am Ziel **ohne** `--snapshot` wiederholen. Der Snapshot
   gilt nur in der offenen Quellsitzung. Beim Vergleich
   Versionskommentare und zufällige `\restrict`-Kennungen ausnehmen. Bei fachlichen
   Abweichungen anhalten und die Schemaänderungen zuerst separat prüfen.
2. Bei gleichem Schema nur die Daten laden. Bei einem neuen Ziel zuerst
   `CREATE SCHEMA public;` aus der geprüften Arbeitskopie entfernen und das
   Schema laden. In der Importtransaktion den Suchpfad auf `public, extensions` setzen,
   [API-Rechte sichern](../backend/hwb/util/secureCapDataApi.sql), Daten laden
   und Rechte erneut prüfen. Bei der Probe übernommene Anmeldungen im selben
   Commit sperren und Einmal-Token entwerten. Vor der Freigabe die ursprünglichen
   Kontosperren aus dem frischen Export berücksichtigen.
3. Eigene Laufzeitrolle ohne Eigentum und ohne `BYPASSRLS` einrichten.
   Eine frühere Testrolle bleibt ohne Anmeldung und Tabellenrechte.
   Tabellenrechte und RLS-Policies je Zugriff vergeben. Danach separat
   `psql -X -v ON_ERROR_STOP=1 -v cap_role=<Rolle> -f backend/hwb/util/installSupabaseSessionCheck.sql`
   aus dem Repo ausführen. Das Skript hat eine eigene Transaktion.

## Abnahme

- Zeilenzahlen je Tabelle gegen den Snapshot, Sequenzstände, Spalten, Views,
  Indizes, Constraints, Trigger, Funktionen, Rollen, Policies und effektive
  Rechte vergleichen. Anbieter je Identität zählen. Für Bilder Anzahl,
  Byte-Summe und SHA-256 einer festen Stichprobe abgleichen.
- [Laufzeitrechte](cap-runtime-access-check.md) und [Data API](data-api-access-review.md)
  mit öffentlichem Schlüssel und gewöhnlichem Testkonto prüfen. Für den
  Funktionstest nur ein neues, vorbestätigtes Wegwerfkonto verwenden. E-Mail-Login,
  Stempel, freigegebenes Bild, Tour, Kontolöschung und Zurückweisung der alten
  Sitzung prüfen. Bei abgeschalteter Queue nur die zugehörige Auth-Löschung
  einzeln abschließen. Lokale Exporte, Protokolle und Testdateien löschen und
  das Fehlen des Arbeitsverzeichnisses prüfen.

## Freigabe und Rückweg

1. Erst zur Freigabe bei [Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
   im Web-Client die autorisierte Redirect-URI
   `https://<ziel-ref>.supabase.co/auth/v1/callback` ergänzen. Für die
   [native Apple-Anmeldung](sign-in-with-apple.md) in Supabase die bisherige
   Bundle-ID als Client-ID übernehmen. Nur bei zusätzlicher Web-Anmeldung die
   Domain und Return URL in der Apple Services ID ergänzen.
   Bisherige Einträge für den Rückweg behalten.
2. In Supabase Anbieter mit passenden Client-IDs und Secrets, Site URL,
   [Redirects](app-links.md), [SMTP und Vorlagen](supabase-auth-mails.md)
   sowie [JWT- und Auth-Einstellungen](supabase-auth-migration.md) prüfen.
   Web- und native Anmeldungen einschließlich Apple-Widerruf abnehmen.
3. Für Web-Build und EAS `EXPO_PUBLIC_SUPABASE_URL`,
   `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` und `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS`
   setzen. Neue iOS- und Android-Versionen vorab zur Freigabe vorbereiten.
   In der App-Verwaltung den verpflichtenden Update-Hinweis für iOS und Android
   auf Versionen unterhalb des neuen Builds begrenzen. Erst aktivieren, wenn die
   Updates in beiden Stores verfügbar sind. Der Hinweis braucht eine Verbindung.
   Nach dem Wechsel erneut mit demselben Konto anmelden. Backend-Adresse und
   interne Nutzer-IDs beibehalten, damit offene Offline-Stempel zugeordnet bleiben.
   Bis zur Synchronisation weder die App löschen noch ihre Daten zurücksetzen.
4. Neue Cloud-Run-Revision in `europe-west1` zunächst ohne Traffic bereitstellen.
   Datenbankbindung, TLS, `SUPABASE_URL` und `SUPABASE_SECRET_KEY` zusammen auf
   das Ziel setzen. Getrenntes Schema-Deployment, `DEPLOY_ON_START=false` und
   geprüfte Laufzeitrolle verwenden. Web-Build und Revision gemeinsam testen.
   Nach Abnahme Traffic umstellen, Apps freigeben, Schreiben und Jobs ausschließlich
   am Ziel aktivieren. Dann die Regionsangaben in
   [legal-content.js](../backend/hwb/srv/legal-content.js) prüfen
   (`hostingDetails` und zusätzlicher London-Verweis in `privacy`).
5. Bei Fehlern vor den ersten neuen Schreibvorgängen alte Revision, Auth,
   App-Konfiguration und Jobs in London gemeinsam reaktivieren. Nach neuen
   Schreibvorgängen zuerst beide Seiten sperren und Änderungen einschließlich
   Auth und Offline-Synchronisation abgleichen. Erst nach geprüfter Rückübernahme
   wieder öffnen.

## Zeitplanung

Bei der Probe dauerten Export und Import rund 2 min 25 s und 1 min 57 s.
Für die Wartung zunächst 30–45 Minuten einschließlich Abnahme, Umschaltung
und Rückwegreserve einplanen. Store-Prüfung und Anbieter-Einrichtung vorziehen.
Bei geändertem Datenvolumen oder anderer Verbindung erneut messen.

Supabase beschreibt den Ablauf in [Backup and Restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
und [Migrating Auth Users](https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects).
