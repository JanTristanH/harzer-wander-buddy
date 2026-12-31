# Getting Started

## Explicit local auth profiles

| Profile | Backend command | App / browser |
| --- | --- | --- |
| `dev-basic` | `npm run watch:basic` (or `start:basic`) | Separately run `npm run web:basic --prefix app` from repository root; `http://localhost:8081/login` |
| `dev-sso` | `npm run watch:sso` (or `start:sso`) | Build with `./scripts/build-and-copy-rnweb.sh` from repository root; `http://localhost:4004/app/rnweb` |
| `production` | Existing container startup | Existing PostgreSQL and Supabase Auth configuration |

Both local profiles use the ignored SQLite database `db.local.db`. Their startup
scripts copy the checked-in `db.sqlite` seed on first start only; existing local
visits and profile edits are never overwritten and do not change tracked files.
Start only one CAP profile on port 4004 at a time. `PORT=4005 npm run start:basic` can
run alongside SSO, but then Expo must use `EXPO_PUBLIC_BACKEND_URL=http://localhost:4005`.

`dev-basic` uses real HTTP Basic headers and only explicitly configured test accounts,
with the test login from `../../AGENTS.md`. No wildcard users or default CAP mock users
are accepted. A valid login provisions the local `ExternalUsers` record so profile,
onboarding and ownership checks work with the same user ID. Test users have no admin
role by default. Basic cannot be combined with `production`.

`dev-sso` uses Supabase Auth bearer authentication. Configure SUPABASE_URL and
SUPABASE_SECRET_KEY from a dedicated test project; see sample.env and the runbook.
There is no implicit tenant fallback.

These local defaults do not apply to production. The existing `development` default
and container startup remain unchanged.

## Running this project

SQLite uses Node's built-in `node:sqlite` driver (Node 22.12 or later); no native
module has to be built.

After pulling a schema change (such as the CAP 10 upgrade), an existing `db.local.db`
keeps its old schema. Delete it to start again from the updated `db.sqlite` seed.

- run `cds watch` to start the backend
- the frontend is also served via the cds server
  - Maintained web entry: http://localhost:4004/app/rnweb
  - Old addresses of the removed UI5 frontend redirect to the RN web start page.
- The profiles `memory`, `development` and `production` are available and can be selected using the `--profile` flag
  - `development` is selected as default with a persistent database
  - to get dummy data, rename the folder `DoNotDeploy-data` to `data` and run `cds deploy`
  - `production` takes the PostgreSQL connection from environment variables, see [Database](#database). `devPostgres.cdsrc.json` contains the connection details if a container is run from the `pg.yml` file. (`docker-compose -f pg.yml up -d`)
- building and publishing the final docker container is handled via github actions via tags

## React Native Web via CAP

Use the separate Expo web dev server only with `dev-basic`; do not use it for local Supabase Auth login. The Supabase Auth SPA configuration is meant for the RN web build served by the CAP server.

Install dependencies once, from the repository root, if either `node_modules` directory is missing:

```bash
npm ci --prefix app
npm ci --prefix backend/hwb
```

Build and copy the RN web HTML/assets into the CAP app folder from the repository root:

```bash
./scripts/build-and-copy-rnweb.sh
```

The script runs `npx expo export --platform web` in `app/` and replaces `backend/hwb/app/rnweb` with the generated `app/dist` output.
Edit the source files under `app/`; do not edit `app/dist` or `backend/hwb/app/rnweb`, since both are generated. Re-run the build-and-copy script after each web change, then reload the browser.

Then start CAP:

```bash
cd backend/hwb
npm run watch
```

Open the RN web app through CAP:

- http://localhost:4004/app/rnweb

Supabase Auth configuration, callback allowlists and server secrets are described
in [the migration runbook](../../docs/supabase-auth-migration.md). The former
cookie-login entry points redirect to the maintained RN web login.

## Needed Environment variables

Copy `sample.env` to `.env` for local development. Keep the `.env` file local and do not commit secrets.

For bearer authentication set `SUPABASE_URL` and server-only `SUPABASE_SECRET_KEY`.
Use the matching project URL and Publishable-Key in the Expo build. The exact
issuer is derived from the project URL; audience is fixed to `authenticated`.
Legacy `ISSUER_BASE_URL` and Auth0 M2M credentials are only used to finish old
provider deletion jobs. There is no backend cookie-login configuration.

A request gets `401` only if the login itself is invalid; the app then signs out. If
Supabase or the database cannot be reached, or the configuration is wrong, the answer is
`503` and the log line starts with `[auth]`.

The production start checks the configuration and logs every missing or invalid variable
with the prefix `[configuration]`. Without a valid `SUPABASE_URL` or `SUPABASE_SECRET_KEY`
it stops, because no signed-in request could succeed. Other problems only switch off a
feature, so the server still starts.

For deployment, environment variables may be provided directly to the container.

## Database

Production runs on PostgreSQL. The repository contains no address or login data; set
them as environment variables in the deployment:

| Variable | Required | Value |
| --- | --- | --- |
| `CDS_REQUIRES_DB_CREDENTIALS_HOST` | yes | Host name of the database |
| `CDS_REQUIRES_DB_CREDENTIALS_USER` | yes | Database user |
| `CDS_REQUIRES_DB_CREDENTIALS_PASSWORD` | yes | Password, preferably from a secret store. A purely numeric password is not supported, because CAP parses it as a number. |
| `CDS_REQUIRES_DB_CREDENTIALS_PORT` | no | Default `5432` from `.cdsrc.json` |
| `CDS_REQUIRES_DB_CREDENTIALS_DATABASE` | no | Default `postgres` from `.cdsrc.json` |

If host, user or password is missing, server start, schema deployment and the account
deletion job stop before connecting and name the missing variables. There is no
fallback to localhost or `PG*` variables.

The notation `cds.requires.db.[production].credentials.host` (used in
`docker-compose.yml`) also works. If both are set for the same value, it **takes
precedence** over `CDS_REQUIRES_DB_CREDENTIALS_*`.

Strict certificate checking and the trusted CA stay in `.cdsrc.json`
([details](#supabase-database-tls)); CAP merges the file with the variables. Do not set
any `CDS_REQUIRES_DB_CREDENTIALS_SSL*` variable in production: it would override the
certificate check. Only for a local PostgreSQL without TLS use
`CDS_REQUIRES_DB_CREDENTIALS_SSL=false`.

For local use of the `production` profile, the ignored `.cdsrc-private.json` works too.

### Cloud Run: set variables first, then deploy

1. Add the required variables to the running service (**Edit & deploy new revision →
   Variables & Secrets**), and to the account deletion job if it exists. Keep all other
   variables; with `gcloud`, use `--update-env-vars` / `--update-secrets`, not `--set-env-vars`.
2. Check that the new revision of the **current** image starts and answers requests.
3. Only then deploy an image without credentials in `.cdsrc.json` (merge to `main`).

Without step 1 the new revision does not start. To roll back, send traffic to the
previous revision; the variables can stay.

## Export live data as CSV

Use these endpoints to export live DB content for CAP seed files.

- `GET /export/csv`
  - Lists all supported entities and direct download URLs.
- `GET /export/csv/:entity`
  - Exports one entity as CSV (`text/csv`) with filename `hwb.db.<Entity>.csv`.
  - Example: `/export/csv/Stampboxes`

The export endpoints require authentication (browser session or bearer token).

Example with bearer token:

```bash
npm run download-csv-exports -- \
  --base-url https://app.harzer-wander-buddy.de \
  --session-cookie 'eyJ...'
```

## Todo

- implement api call to maps to get times (by travel type) ✔️
- persist calculated Travel Times ✔️
- implement DFS to suggest routes ✔️
- UI für suggested routes -> General route planning & viewing ✔️
- dev deploy on domain ✔️
- Too many parking spaces obscure the relevant neighbor travel times. ✔️
  - admin ui for adding and removing spots ✔️
  - recalculate routes button ✔️
  - display routes for spot ✔️
- ~~ distance < 10 km instead of  n nearest neighbors ~~ -> too many
- set up better demo users ✔️
~~ - configure aiven postgres ~~ -> did not work, local docker postgres ✔️
- Stampings are not user dependant ✔️
- enhance data quality, parking spaces & routes ✔️ (ongoing)
- route calculation broken -> starting parking spaces not correct (fixed itself) ✔️
- link spot to external search ✔️
- Mobile optimization & UI overhaul with mobile optimization	✔️
    - better units in dialog ✔️
    - show used parking spaces on route view ✔️
    - show user location on map ✔️
    - allow parking toggling ✔️
    - enhance List / route handling ✔️
      - different map routes (dotted for walking) ✔️
    - fix map label toggling combined with zoom ✔️
- Redirect to Login from webapp ✔️ (use /app/...)
- Create logout button ✔️
- deploy docker to server ✔️
- backup current parkin spaces ✔️
- add landing page for app domain ✔️
- implement search above ✔️
- show start parking space ✔️
- show user location on map and center on it ✔️
- update Readme for dev instructions ✔️
- build ui5 app & rewrite path in express ✔️
- sorting column ✔️
- add quick view for selected POI ✔️
  - contains navigate to button that opens maps ✔️
  - link to external site ✔️
  - fix user experience on mobile for this view -> pull up card ✔️
- refactor routes to use joined travel time key (-> persist later, can recalculate dynamically) ✔️
- badge progress overview ✔️
- basic tour planning ✔️
  - clicking a poi should move it to the center of the map ✔️
  - start navigation from tour view ✔️
  - stamp from tour view ✔️
  - quick add poi from map to end of tour ✔️
- Verify automatic tours are working ✔️
- make website installable ✔️ (https://maskable.app/editor -> for icon edit)
- nice illustrated message on initial routes view -> show list of tours ✔️
- have map start near me if possible & keep viewport on reload ✔️
- add elevation to travel times ✔️
- verify deploy works without deleting prod data ✔️
- call `addElevationToAllTravelTimes` on live system ✔️
- privacy policy & usage notes => maintain in `srv/legal-content.js` only; the website pages /policies/privacy-policy & /policies/terms-of-service forward to /legal/datenschutz & /legal/nutzungshinweise ✔️
- maintain cookie policy (currently only tecnical cookie, so not needed ✔️)
- Filtering on Map view -> Goethe weg usw. ❌
- upgrade developer to production key ❌
- minimum authority ✔️
  - admin role ✔️
  - only edit my own tours ✔️
  - add new audience to prod docker ?❌?
- show user profile picture ✔️
- set up social media ✔️
- set up jeykell pages for seo ✔️ -> indexing does not work as intended; maybe use cloudflare pages
- trackability total users / users active in the last x days (historical Auth0 implementation; Supabase dashboard acceptance remains open)
- UI overhaul II -> fix up design
  - mainly tour handling

# Last stretch before rewrite 
- show personalized stamp count in addition to total on tour page ✔️
- Friends feature ✔️
  - show group status on map ✔️
  - show group status on transient tour ✔️ (semi polished)
  - send and accept friend requests ✔️
  - display stamping state of group member on tour (detail) page ✔️
  - Profile Page (with edit for my User) ✔️
  - navigation to other Users Profile ✔️
  - display stamp list of friend and mine ✔️
  - initials for empty picture formatter ✔️
  - see friends of user and add via profile page ✔️
- remove event handler in tour view ✔️ (Workaround)
- authorize friend to stamp for me ✔️
- are you sure when deleting stampings ✔️
- support maps.me navigation ✔️
  - handle navigation on desktop ❌
- refactor scroll container on POI card / nearby stamps ✔️
- delete stamping from poi card ✔️
- Password User filter seems to not work on profile page (stamped by me)
- move GoogleMaps geo location API key / call into backend 

## Intermediate Fixes

- store group in url for reload
- click interaction on tour map is missing

## MVP 2

- friends can edit my tour + edit as own tour
- more graceful failing of edit tour and don't allow in the first place 
- share tour with preselected group?
- badges on profile page
- last stamped on profile
- stamp tour with one button and stamp for whole group
- open individual travel time in maps or hiking app like komoot
- add images & descriptions to stamps
- refactor starting algorithm
  - nearest
  - from stamp
  - from my location
- Update color schema of app to match background of mascot
- look into sapui5 vs openui5 (openUi5 does not have GeoMap) ✔️
- look into problem with 24 remaining routes
- export live data to dummy data
- fix handler to be normally performant: this.after('READ', `Stampboxes` -> use joins to load only needed group information
- Profile page ✔️
  - saved tours
  - overview achievements
  - timeline for stampings (allow change of date)
- monetization strategy ads from 5th login on?
- optional: generate AI descriptions for routes
- card based view of routes ✔️
  - highlight selected travel on map ✔️
- update demo data from live system
- allow manual changes to routes ✔️
- paid parking info
- shareability for routes ✔️
- cute mascot ✔️
- compliant map server ~ (Current is okay for personal project, user MapBox later)
- Comments on Stamps to mark missing / broken ones
- support for multi book management

## Backlog

- add maps api key from env to index file
- save some hand picked default routes
- save height profile for routes ✔️
- link to park for night parking
- score for completing area
- score where walking from other side would be easier
- Admin Master data app -> new Stamps & moving
- Admin Master data app -> update path of a TravelTime
- Deal with legacy Stamps & check for deviation on HWN site
- History view for changed stamps

## Tourenautomatik: API-Vertrag

Die App sucht per POST mit den Angaben im Anfrageinhalt: `searchHikingRoutes` (angemeldet)
und `searchGuestHikingRoutes` (Gäste, Dienst `public`).

Die Suche liefert `{ results, searchLimited }`. `maxDuration` ist das
Zeitbudget in Sekunden inklusive Rückweg und optionaler Fahrten zwischen
Parkplätzen; die Anreise zum ersten Parkplatz und Pausen sind nicht enthalten.
Die Suche darf mehrere gespeicherte Fahrten zwischen Parkplätzen verketten. Vor der
Ausgabe ersetzt das Backend jede Kette durch eine Direktfahrt vom ersten zum
letzten Parkplatz, ohne Zwischenparkplätze.

- Die Suche berechnet Direktfahrten nur für ausgewählte Vorschläge, je
  gerichtetem Parkplatzpaar höchstens einmal, mit höchstens 10 Google-Berechnungen und
  8 Sekunden Gesamtzeit. Nach drei Fehlern startet sie keine weiteren
  Berechnungen. Für einen eigenen BRouter begrenzt nur die Zeit die Direktfahrten. Google-Aufrufe zählen zum monatlichen Routes-Limit.
  Gäste planen ohne Fahrten und lösen keine Anfrage aus.
- Ist für das gerichtete Paar schon eine Direktfahrt gespeichert, wird sie ohne neue
  Anfrage verwendet.
- Führt eine Kette zu einem ihrer Parkplätze zurück (A → B → A), entfällt dieser Teil.
- Danach werden Dauer und Zeitbudget geprüft und die Vorschläge neu sortiert.
  Während der Suche zählt noch die Dauer der Kette.
- Fehlt die Direktfahrt (Fehler, Limit, ungültige Antwort) oder ist sie zu lang,
  entfällt der Vorschlag. Alternativen ohne Kette bleiben erhalten.
- Gültige neue Direktfahrten werden als eigene `TravelTimes` gespeichert, damit sich
  der Vorschlag speichern lässt und spätere Suchen sie nicht erneut bezahlen.
  Bestehende Segmente ändern sich nicht.

`maxDistance` begrenzt die Gehstrecke in Metern. Die Suche beginnt an den zwei
nächsten Parkplätzen zur angegebenen Position.

`groupFilterStampings` enthält kommaseparierte IDs akzeptierter Freunde. Der
aktuelle Nutzer ist immer dabei; doppelte IDs und wiederholte Stempelbesuche
werden nur einmal gezählt. `groupMode` ist `missing_all` (fehlt jeder Person) oder
`missing_any` (fehlt mindestens einer Person, Standard). `minStampCount` bezieht
sich auf die Anzahl passender Stempel im gewählten Modus.

Die höchstens fünf Vorschläge werden nach passenden Stempeln absteigend, dann
nach Dauer und Gehstrecke aufsteigend sortiert. Vorschläge mit derselben
Stempelmenge werden zusammengefasst. Vorschläge füllen mindestens 85 % der Zeit.
Gibt es bis zu einer Stunde Wanderzeit davon weniger als drei, folgen dahinter
kürzere Runden aus der Nähe mit anderen Stempeln, die mindestens die halbe Zeit
nutzen. Erreicht keine Runde die 85 %, kommen die längsten zuerst. `stampCount` zählt alle unterschiedlichen
Stempel der Route; `matchingStampCount` zählt die zum Modus passenden und
`newStampCountForUser` die für den aktuellen Nutzer neuen Stempel.
`AverageGroupStampings` ist die durchschnittliche Anzahl bereits vorhandener
Stempel pro Gruppenmitglied, unabhängig von Wiederholungsbesuchen.

Wie bei `Tours` enthält `path` sortierte Links mit `travelTime_ID`, `rank`
(512er-Schritte) und eingebettetem `travelTime`, einschließlich `positionString`.
`idListTravelTimes` kann direkt zum Speichern über die vorhandene `Tours`-API
verwendet werden. Das Speichern erfolgt separat vom Berechnen.

`previewSvg` enthält ein kompaktes Routenbild aus der echten Segmentgeometrie.
Gespeicherte Touren cachen es in `Tours.previewSvg`; bestehende Touren erhalten
fehlende Vorschaubilder beim Lesen. Änderungen an der POI-Liste erzeugen das Bild
neu. Die große App-Vorschau verwendet weiterhin eine interaktive Karte.

Zusätzlich gibt es für gespeicherte Touren ein 320×240-WebP (typisch 4–7 KB) mit
einer vereinfachten Karte aus OpenFreeMap-Vektorkacheln (wie die Hauptkarte) und
der Route darüber. Gezeichnet werden nur Wald, Wiesen, Siedlungen, Wasser, Straßen
und Wege ohne Beschriftung (MVT → SVG → `sharp`, kein nativer GL-Renderer).

- Die API liefert `previewImageVersion`, einen Hash aus `idListTravelTimes` und der
  Stil-Version (`PREVIEW_STYLE_VERSION` in `srv/tour-preview-map.js`). Er wird beim
  Lesen berechnet; jede Routenänderung, auch per `PATCH`, ergibt eine neue Version.
  Ein `PATCH` auf `idListTravelTimes` wird wie das Anlegen geprüft (verbundene,
  vorhandene Segmente, höchstens 63 wegen `Tour2TravelTime.rank`) und aktualisiert
  Kennzahlen, SVG und Links; eine leere Route wird mit `400` abgelehnt.
  Ohne `idListTravelTimes` im `$select` oder bei abgeschaltetem Rendering ist sie `null`.
- Die App lädt öffentlich `GET /tour-preview/<ID>.webp?v=<previewImageVersion>`
  (Touren sind öffentlich). Fehlt das gespeicherte Bild für diese Version, rendert
  der Endpunkt es innerhalb des Requests (CPU auch bei Cloud Run mit
  request-basierter Abrechnung zugeteilt), speichert es Base64-kodiert in
  `Tours.previewImage` und liefert es aus. Kein Hintergrundjob, die Tourliste wartet
  nie. Höchstens zwei Renderings gleichzeitig, gleiche Anfragen und gleichzeitige
  Kachel-Downloads werden zusammengefasst; mehr als 32 auf Renderings wartende
  Requests ergeben `503` mit `Retry-After`.
- Passt `v` zur aktuellen Version: `Cache-Control: public, max-age=31536000,
  immutable`, sonst 60 s mit `stale-while-revalidate`. Die Version ist ein
  schwacher ETag (304 bei `If-None-Match`), weil neue Kacheldaten die Bytes eines
  späteren Renderings leicht ändern können. Schlägt das Rendern fehl, antwortet der Endpunkt mit
  `404` und `no-store` und versucht es für diese Version erst nach 60 s erneut; die
  App zeigt dann wie bei Ladefehlern das SVG und versucht es nach 30 s erneut.
- Die Kachelvorlage aus der TileJSON muss HTTPS auf demselben Host wie die
  konfigurierte TileJSON verwenden; Redirects werden nicht verfolgt. Der
  Kachel-Cache ist auf 32 MiB begrenzt, einzelne Kacheln auf 2 MiB.
- Die Kartenquelle ist über `TOUR_PREVIEW_TILEJSON_URL` konfigurierbar (Standard
  `https://tiles.openfreemap.org/planet`, `off` deaktiviert das Rendern; `npm test`
  setzt `off`). Die App zeigt „© OSM“ auf dem Bild und unter der Tourliste die
  vollständige Quellenangabe (OpenFreeMap © OpenMapTiles, Daten ©
  OpenStreetMap-Mitwirkende) mit Link auf openstreetmap.org/copyright.

Die Felder `Tours.previewSvg`, `Tours.previewImage` und `Tours.previewImageVersion`
legt der Produktionscontainer beim Start an (`util/startProduction.js` führt
`cds.deploy` aus, solange `DEPLOY_ON_START` nicht `false` ist; bestehende Daten
bleiben erhalten). Mit `DEPLOY_ON_START=false` vorher `npm run deploy:postgres`
ausführen. Das Seed-/SQLite-Deployment ist nur für lokale Testdaten.

Die Suche ist durch `maxDepth` (2–24 Segmente, Standard 12; eine Kette von Autofahrten zählt
als ein Segment) und 2.000 Teilrunden je Etappe und Startparkplatz begrenzt (100 mit
Autofahrten). Gesucht wird ab den fünf nächsten Parkplätzen. Die nächsten fünf kommen
dazu, wenn eine Runde dort mehr neue Stempel bringt oder die Zeit besser ausfüllt. Bei `searchLimited: true` sind die Ergebnisse gültige
Vorschläge innerhalb des Budgets, aber die Suche wurde vorzeitig begrenzt. Auch
ansonsten gilt die Optimierung nur innerhalb des vorhandenen Wegegraphen, der
geprüften Startparkplätze und der gewählten Segmenttiefe. Die App darf deshalb keine
global optimale Route versprechen. Fehlerhafte Parameter werden mit 400 und
nicht akzeptierte Gruppenmitglieder mit 403 abgelehnt.

Tests: `npm test` aus diesem Verzeichnis, inklusive HTTP-Tests für Berechnung und
Speichern über die bestehende Touren-API.

## Build with Docker locally 

- run `docker build . -t hwb`
- connect to Github registry via VS Code extension
- push all lowercase


## Nice Blog

- Authentication (createdBy) https://community.sap.com/t5/technology-blogs-by-members/cap-demystify-user-authentication/ba-p/13488676

## Supabase database TLS

The production profile in `.cdsrc.json` trusts the public Supabase Root 2021 CA
for PostgreSQL only. Before it expires on 2031-04-26 or when changing poolers,
refresh `credentials.ssl.ca` from the project's [Database Settings](https://supabase.com/docs/guides/platform/ssl-enforcement).
Verify the chain and hostname with the new CA before deployment. The container
check requires at least 30 days of remaining validity.

## Roles and Supabase Auth

Only server-controlled `app_metadata.roles` grants `admin`/`moderator`.
The backend reads current user metadata and checks the session on every request.
Install `util/installSupabaseSessionCheck.sql` as the database deployer with
`psql -v cap_role=<runtime-role> -f util/installSupabaseSessionCheck.sql`.
The runtime role needs EXECUTE on the private session check.
See [the migration runbook](../../docs/supabase-auth-migration.md) for identity
mapping, SQL permissions, provider deletion, callbacks, SMTP and rollout.

## Image compression and database traffic

The app already prepares profile uploads at a maximum edge of 1024 pixels and
quality 70 (WebP, with JPEG fallback). The backend now also optimizes JPEG, PNG,
WebP, GIF, TIFF and AVIF uploads to `Attachments`, including OData V2/V4 media PUTs
and inline content on CREATE/UPDATE. The shared server settings are in
`srv/image-processing.js`: WebP, 1024 pixels, quality 70. Images are oriented before
resizing; output metadata is removed. Files are replaced only when smaller.
Animated/multipage files and other attachment types are preserved. Invalid images
are rejected; processing is limited to 20 MiB input and 40 megapixels.

Deploy the CDS schema before running the new backend: `Attachments_local` gains a
nullable `compressionProfile` column. The existing container startup runs the
schema deployment. Stored content stays in the database and existing URLs stay valid.
External profile-picture URLs (for example legacy provider/Gravatar) are unaffected.

An authenticated user with the `admin` role can optimize existing attachments:

```http
POST /odata/v4/api/compressExistingImages
Authorization: Bearer <admin-access-token>
Content-Type: application/json

{"batchSize":10}
```

The response includes `processed`, `compressed`, `skipped`, `failed`, `failedIds`,
`bytesBefore`, `bytesAfter`, `bytesSaved`, `hasMore`, and `nextAfterId`.
When `hasMore` is true, send `nextAfterId` as `afterId` in the next POST, retaining
`batchSize` (default 10, maximum 50). The endpoint reads one image at a time;
row locks prevent concurrent uploads from being overwritten. Each batch commits
atomically. Unreadable/oversized images are reported in `failedIds` and retained;
continue with the cursor to process subsequent images. A new run without `afterId`
retries failed images. Successfully evaluated images are marked with the settings
version, preventing repeated lossy recompression and unnecessary blob reads on
repeat runs. Changing the shared settings makes them eligible again. No backfill
is run automatically; its first pass necessarily reads existing image data.

Authenticated image-content GETs use a per-process LRU memory cache (5-minute TTL,
32 MiB total, at most 2 MiB per entry), including profile-picture requests through
the existing attachment URLs. Cache keys include user, tenant and query; CAP
checks authorization on every hit. Successful attachment writes/deletes and
backfill batches invalidate the local cache. Other server instances expire their
copies within five minutes. Large images still stream normally, without being
cached. Restarting the server clears the cache. This reduces database reads as
well as the bytes transferred for compressed images.

From the mobile app, open **Profil → Admin → Bilder komprimieren** and tap
**Komprimierung starten**. The app processes batches automatically and displays
saved MiB plus compressed, unchanged and failed counts. You can pause and resume;
backgrounding the app or leaving the screen stops after the current request.
Keep the screen open to finish the run. If you return later, starting again safely
skips images already processed by the server. The control requires admin access
and an online connection.

## Routing mit BRouter

Mit `BROUTER_URL` (Basis-URL, z. B. `http://brouter:17777`) berechnet CAP neue
Fuß- und Autowege über einen selbst betriebenen BRouter. Für Fußwege nutzt CAP
`hiking-mountain` mit gesperrter Titan-RT-Hängebrücke und übernimmt die Höhen aus
BRouter. Gehzeiten entsprechen bei allen Routen 4 km/h ohne Steigungszuschlag
(mindestens 60 Sekunden bei positiver Distanz).

Autowege versucht CAP zuerst mit `car-fast`, dann mit `profile:use_restricted=1`
(siehe `deploy/brouter/README.md`) und zwischen Parkplätzen zuletzt mit
`profile:use_offroad=1`. Ohne passenden Weg, bei Ausfall von BRouter und ohne
`BROUTER_URL` übernimmt Google die Routenberechnung. Eine Anfrage darf 10 Sekunden
dauern; nach drei Fehlern fragt CAP im selben Lauf nur noch Google. Für Wege ab dem
Standort eines Nutzers fragt CAP mit `BROUTER_URL` nie Google, sondern nennt
ersatzweise die Luftlinie.

Die Koordinaten stehen im Inhalt einer POST-Anfrage und nicht in der Adresse, damit
sie nicht in Zugriffsprotokollen landen. BRouter braucht dafür
`-DusePOSTRequests=true`. Liegt der Dienst auf Cloud Run (`*.run.app`), schickt CAP
das ID-Token seines Dienstkontos mit.

Die Tourenautomatik rechnet mit `BROUTER_URL` während der Suche nach (`srv/live-ways.js`):

- Die zehn nächsten Parkplätze sortiert sie nach echter Fahrzeit statt Luftlinie.
- Gespeicherte Fußwege mit mehr als dem 1,5-Fachen der Luftlinie berechnet sie neu,
  wenn eine gute Runde davon profitieren könnte. Kürzere Wege kommen als neue Zeile dazu,
  bestehende Touren behalten ihre.
- Läuft eine Runde länger auf demselben Weg zurück, sucht sie einen anderen, höchstens
  8 % längeren.
- `driveThere` und `driveBack` nennen die Fahrt vom Start zur Runde und zurück. Sie
  zählen nicht zur Dauer und werden weder gespeichert noch protokolliert.

Grenzen je Suche: 120 Anfragen und 8 Sekunden, dazu die Direktfahrten mit eigener Zeit.
`MAX_REQUESTS_PER_CALL` gilt hier für Nachrechnen, Direktfahrten und Google jeweils einzeln. Je Instanz stellen alle Suchen zusammen höchstens
8 Anfragen gleichzeitig, und 4 Suchen rechnen nach; weitere suchen mit den gespeicherten
Wegen. Einzelne Wege (Tour bearbeiten, Weg vom Standort) warten nicht hinter Suchen.
Für diese Berechnungen fragt CAP nie Google. Fehlt BRouter eine
direkte Fahrt zwischen zwei Parkplätzen, läuft einmal die Suche ohne nachgerechnete Wege.
Nur sie darf Google fragen, damit nicht mehr Anfragen entstehen als ohne BRouter.

BRouter nur privat betreiben, da die Anfragen Standorte enthalten. Image, Größe,
Zugriffsschutz und Kartenaktualisierung: [deploy/brouter](../../deploy/brouter/README.md).
Mit BRouter berechnete Wege liefern `source: 'osm'`. Die App nennt dann
© OpenStreetMap-Mitwirkende ([ODbL](https://www.openstreetmap.org/copyright)).

## Google-Maps-Budgets

CAP reserviert jedes ausgehende Google-Maps-API-Kontingent vor dem Aufruf in
`hwb.db.GoogleMapsUsage`. PostgreSQL zählt pro SKU und Abrechnungsmonat über
alle CAP-Instanzen derselben Datenbank hinweg. Der Monatswechsel folgt
`America/Los_Angeles`. Die Reservierung bleibt bei einem Providerfehler oder
CAP-Rollback erhalten. Cache-Treffer der Ortssuche verbrauchen kein Budget.

| SKU | Google-Freikontingent pro Monat | CAP-Standard | Umgebungsvariable |
| --- | ---: | ---: | --- |
| Compute Routes Essentials | 10.000 | 9.000 | `GOOGLE_MAPS_MONTHLY_ROUTES_LIMIT` |
| Elevation | 5.000 | 4.500 | `GOOGLE_MAPS_MONTHLY_ELEVATION_LIMIT` |
| Places Text Search Pro | 5.000 | 4.500 | `GOOGLE_MAPS_MONTHLY_PLACES_LIMIT` |

Zusätzlich darf ein Konto je SKU höchstens `GOOGLE_MAPS_DAILY_LIMIT_PER_USER`
Anfragen pro UTC-Tag auslösen (Standard 100, Admins ausgenommen). Gezählt wird im
Speicher je CAP-Instanz. Danach verhält sich CAP für dieses Konto wie bei
ausgeschöpftem Monatsbudget, z. B. mit Luftlinie statt Gehstrecke.

Lehnt Google den Schlüssel ab oder fehlt er, antworten Ortssuche und Routenberechnung
mit `503`, bei einem Ausfall mit `502`. Die Ursache steht im Log unter `[google-maps]`.

Ein Wert von `0` sperrt die zugehörigen Provideraufrufe. Das separate Limit
`MAX_REQUESTS_PER_CALL` (Standard 1.000) begrenzt die Routenaufrufe je
CAP-Anfrage. Ein weiterer Admin-Lauf kann verbleibende Verbindungen ergänzen,
solange das Monatsbudget reicht. Bei ausgeschöpftem Elevation-Budget bleiben
bereits ermittelte Routen erhalten und Höhenprofile können später ergänzt werden.

Beim ersten Rollout in einem laufenden Abrechnungsmonat den bisherigen
Verbrauch je SKU im [Google-Maps-Billing-Bericht](https://developers.google.com/maps/billing-and-pricing/manage-costs)
prüfen und die CAP-Limits für den Restmonat entsprechend absenken. Im
Folgemonat gelten nach Rücknahme dieser temporären Konfiguration wieder die
Standardwerte. Google zählt alle Projekte am Billing-Konto. Andere Datenbanken,
Anwendungen und direkte Kartenaufrufe müssen bei der Budgetverteilung
berücksichtigt werden. Einen zusätzlichen Schutz bieten projektbezogene
Google-API-Quoten. [Google-Preisliste](https://developers.google.com/maps/billing-and-pricing/pricing)

Der produktive CAP-Start legt die Tabelle beim Datenbankdeployment an. Bei
`DEPLOY_ON_START=false` die Schemaänderung vorher über das CAP-Datenbankdeployment
ausrollen. Beide Wege sperren die Tabelle für die Supabase Data API
([Details](../../docs/data-api-access-review.md)). Der Budget-Pool benötigt pro CAP-Instanz bis zu zwei zusätzliche
PostgreSQL-Verbindungen. Lokales SQLite zählt innerhalb der CAP-Anfragetransaktion.
