# CAP-Datenbankrechte: Absicherung gegen die Supabase Data API

## Automatische Absicherung beim Backend-Start

CAP greift über eine eigene Serververbindung auf die Datenbank zu; Browser und App nutzen die Data API nicht. `backend/hwb/util/deployDatabase.js` schließt deshalb bei jedem Start und jedem separaten Deployment alle CAP-Objekte für `PUBLIC`, `anon` und `authenticated`. Schema-Deployment und Absicherung laufen in **einer Transaktion**: Eine neue Tabelle oder View ist nie mit offenen Rechten sichtbar. Standardrechte im Schema `public` bleiben deshalb unverändert; sie beträfen auch fremde Objekte derselben Rolle.

| Weg | Verhalten |
| --- | --- |
| Containerstart (`util/startProduction.js`) | Deployment und Absicherung, danach startet der Server |
| `DEPLOY_ON_START=false` | nur Absicherung; Fehler werden gemeldet und verhindern den Start nie |
| `util/deployProduction.js`, `npm run deploy:postgres` | wie Containerstart, ohne Server |
| `cds deploy` direkt | **ohne** Absicherung; der nächste Backend-Start holt sie nach |
| SQLite, PostgreSQL ohne `anon`/`authenticated` | nichts zu tun |

Die einzige Quelle ist [`secureCapDataApi.sql`](../backend/hwb/util/secureCapDataApi.sql). Dieselbe Datei lässt sich weiterhin von Hand ausführen, als Eigentümer der CAP-Tabellen. Sie arbeitet so:

- **Umfang:** alle Tabellen und Service-Views aus dem deployten Modell (`cds_model`), dazu `hwb_db_*`, `sap_attachments_*`, `cds_model` und Partitionen dieser Tabellen. Die Views (`api_*`, `public_*`, `localized_*`) sind wichtig: Sie lesen mit den Rechten ihres Eigentümers, RLS auf den Tabellen schützt sie nicht. CAP legt einige bei jedem Start neu an.
- **Rechte entziehen**, wenn welche vorhanden sind. Das wartet nicht auf laufende Abfragen.
- **RLS einschalten**, wenn es fehlt und niemand ausgesperrt wird. Geprüft werden die eigene Verbindung, der Eigentümer, weitere Rollen mit eigenen Rechten an der Tabelle und die Eigentümer darauf aufbauender Views. Jede davon braucht Superuser, `BYPASSRLS`, Eigentümerrechte (auch geerbt, ohne `FORCE RLS`) oder eine Policy für alle Zeilen. Eigene Policies werden nicht angelegt.
- **Ergebnis kontrollieren:** effektive Rechte einschließlich `PUBLIC`, Vererbung und Spaltenrechten. Rechte, die eine andere Rolle erteilt hat, überstehen ein `REVOKE`.
- **Gleichzeitige Starts** deployen nacheinander (Advisory Lock, höchstens 30 s). Auf eine Tabellensperre wird höchstens 500 ms gewartet; ist eine Tabelle belegt, folgt RLS beim nächsten Start. Stimmt alles, bleiben die Tabellen unberührt.

### Was den Start verhindert

| Meldung `[cap-data-api]` | Bedeutung | Start |
| --- | --- | --- |
| `Schema deployment rolled back` | Das Deployment würde ein Objekt öffnen, das neu ist oder bisher geschlossen war, oder eine neue Tabelle ließ sich nicht prüfen. Alles wird zurückgerollt. | **verhindert** |
| `public_access` | CAP-Objekt ist öffentlich zugänglich. War es das schon vorher, wird nur gemeldet. | siehe Bedeutung |
| `not_owner` | Änderung nötig, aber die Verbindung ist nicht Eigentümer. Nichts geändert. | erlaubt |
| `rls_would_block_role` | RLS fehlt und würde eine Rolle aussperren. Nichts geändert. | erlaubt |
| `grant_without_rows` | Ein Recht besteht weiter, RLS ohne passende Policy gibt aber keine Zeilen frei. | erlaubt |
| `revoke_failed`, `revoke_time_limit`, `rls_failed`, `rls_time_limit` | Einzelne Änderung gescheitert (mit SQLSTATE) oder verschoben. Maßgeblich ist die Kontrolle danach. | erlaubt |
| `other_view_access` | Eine View außerhalb des CAP-Modells gibt CAP-Daten öffentlich weiter. Wird nie geändert. | erlaubt |
| `model_unreadable`, `Check failed` | Modell oder Prüfung nicht ausführbar. | erlaubt, außer es entstanden neue Tabellen |

Ein Abbruch schützt nur, solange sich die Öffnung zurückrollen lässt. Ein Zustand, der schon vorher bestand, bleibt mit und ohne diesen Prozess gleich offen; ein Abbruch würde dann nur Neustarts und neue Instanzen ausfallen lassen. Deshalb **`public_access` in den Logs überwachen**.

**Notausgang:** `CAP_DATA_API_GUARD=warn` sichert weiter ab, bricht aber nie ab. `CAP_DATA_API_GUARD=off` lässt Absicherung und Prüfung ganz aus. Standard ist `enforce`. Nach der Behebung wieder entfernen.

Logs enthalten nur Objektnamen, Meldungscodes und SQLSTATE, keine Treibermeldungen, Rollen oder Zeileninhalte.

### Grenzen

- Die Runtime-Rolle in Produktion ist **weiterhin nicht bestätigt** ([Prüfpfad](cap-runtime-access-check.md)). Die Automatik nutzt die tatsächliche Verbindung des Backends. Läuft das Deployment getrennt mit einer anderen Rolle, erkennt sie die Runtime-Rolle nur an deren eigenen Rechten an der Tabelle, nicht an Zugriff über `PUBLIC` oder eine geerbte Rolle.
- Funktionen/RPCs, andere Schemas (außer dem Schema der CAP-Verbindung) und die Konfiguration von Data API und GraphQL werden nicht geprüft.

### Lokal testen

```sh
HWB_TEST_POSTGRES_URL=postgres://postgres@127.0.0.1:5432/postgres \
  node --test test/deploy-database.test.js   # in backend/hwb, nur lokale Wegwerf-Datenbank
```

## Befund vom 7. November 2026

Der folgende Teil beschreibt den Stand vor der Automatik.

Am 7. November 2026 wurde das verbundene Projekt `vdqdopjinjyginervesk` ausschließlich lesend geprüft. Projektstatus gesund, Region eu-west-2, keine Entwicklungsbranches. Der öffentliche JWKS-Endpunkt liefert ES256. Der Security Advisor lieferte keine Befunde; das ist kein vollständiger Rechtebeleg.

Die Tabellenübersicht zeigt für 15 öffentliche CAP-Tabellen einschließlich `cds_model` deaktivierte RLS. Eine anschließende Abfrage der PostgreSQL-Kataloge bestätigte für **anon und authenticated SELECT, INSERT, UPDATE und DELETE auf allen 15 Tabellen**, einschließlich Profilen, Freundschaften, Besuchen, privaten Notizen und Bildreferenzen. `anon` besitzt außerdem USAGE auf public. Es wurden keine persönlichen Datensätze abgerufen oder verändert. Die Erreichbarkeit über eine konkrete öffentliche REST-Anfrage wurde nicht mit Nutzerdaten getestet; die bestätigten Datenbankrechte widersprechen bereits der vorgesehenen ausschließlich serverseitigen CAP-Nutzung.

### Konkrete Änderung zur Betreiberprüfung

Die vorhandene [SQL-Vorlage](../backend/hwb/util/secureCapDataApi.sql) entzieht PUBLIC, anon und authenticated Rechte an `public.hwb_db_*`, `public.sap_attachments_*` (Codeliste, seit CAP 10) und `public.cds_model`. Sie berücksichtigt auch CAP-Views und aktiviert RLS nur auf tatsächlichen Tabellen. Die bisherige Vorlage ließ das kompilierte Modell aus. Fremde öffentliche Tabellen und deren Rechte bleiben unverändert. Views/RPCs in anderen Schemas, SECURITY-DEFINER-Funktionen sowie neue Tabellen nach späteren Deployments müssen zusätzlich geprüft werden; die Vorlage behauptet keine vollständige Absicherung jeder möglichen API.

**Noch nicht im verbundenen Projekt angewendet.** Vorher die tatsächlich von CAP verwendete Datenbankrolle bestätigen und die Änderung auf isoliertem Staging abnehmen. Tabellen-Owner und BYPASSRLS-Rollen behalten Zugriff. Eine dedizierte Runtime-Rolle ohne diese Eigenschaften benötigt explizite serverseitige Policies und Grants. Ohne diese Rollenprüfung kann Aktivieren von RLS den laufenden CAP-Zugriff blockieren. Keine pauschalen Browser-Policies für sämtliche Nutzerdaten hinzufügen.

Die Vorlage wurde mit synthetischen Daten in einem wegwerfbaren lokalen PostgreSQL-17-Container geprüft: Browserrollen verlieren Lese-/Schreibrechte an CAP-Tabellen, Modell und CAP-View; RLS ist aktiv; Owner-Zugriff und vorhandene Daten bleiben erhalten; Rechte einer fremden Tabelle bleiben erhalten; zweite Anwendung ist erfolgreich. Reproduktion: `bash scripts/test-cap-data-api-isolation.sh`. Das Skript akzeptiert keine Hosted-Verbindungszeichenfolge und verwendet ausschließlich einen eigenen temporären lokalen Container.

### Abnahme nach tatsächlicher Anwendung

- Katalogabfrage für Clientrechte und RLS wiederholen; neue CAP-Tabellen nach jedem Deployment einbeziehen.
- Mit Publishable-Key ohne Nutzerdatenabfrage nachweisen, dass CAP-/Modell-Endpunkte nicht les-/schreibbar sind; ebenso GraphQL, Views und RPCs prüfen.
- Mit der tatsächlichen Runtime-Rolle CAP-Lesen, eigene/fremde Besuche, private Notizen, Medien und Verwaltung prüfen; keinen Serverzugriff über anon/authenticated erlauben.
- Ausführung, Rollenwahl und Rückfallplan intern dokumentieren; keine Zugangsdaten oder Nutzerexports ins Repository aufnehmen.

Quellen: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [API absichern](https://supabase.com/docs/guides/api/securing-your-api).

### Ergänzender Runtime-Nachweis (7. November)

[Schreibgeschützter Prüfpfad, ausführbare SQL-/HTTP-Prüfungen und verbindliche
Staging-Abnahme](cap-runtime-access-check.md). Die Produktionskonfiguration legt
keine feste Runtime-Rolle fest; `start.sh` deployt vor jedem Start. Die bisherige
Owner-Abnahme ersetzt weder den echten CAP-Rollennachweis noch die Prüfung von
`auth.sessions`, geerbten/Spaltenrechten, alternativen Views/RPCs und zukünftigen
Tabellen. Seit Dezember 2026 läuft die Absicherung beim Start automatisch, siehe oben.
