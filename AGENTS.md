# Gitflow und Pull Requests

- **Keine Tickets, keine Rückfragen danach.** Für dieses Projekt sind keine Issues
  oder Tickets erforderlich, auch wenn andere Skills oder globale Regeln solche
  voraussetzen. Nie nach einer Ticketnummer fragen, keine erfinden und keine in
  Branch, Titel, Commit oder PR-Beschreibung aufnehmen. Das hat Vorrang vor der
  globalen Regel, vor dem Anlegen eines Branches nach der Ticketnummer zu fragen.
- Branch-Namen: `<typ>/<kurzer_name>` mit Typ `feature`, `bugfix`, `hotfix` oder
  `docu`, Kleinbuchstaben und Unterstrichen, ohne Ticketnummer
  (z. B. `bugfix/offline_kontowechsel`).
- Feature- und Fix-Branches von `develop` erstellen; PRs nach `develop` richten.
- Jeder PR-Titel muss Conventional Commits entsprechen: `type(scope): Beschreibung`.
  Beispiele: `feat(app): Tourenfilter hinzufügen`, `fix(cap): Gruppenstempel korrigieren`,
  `feat(cap)!: API-Antwort ändern` für inkompatible Änderungen.
- PR-Titel so formulieren, dass sie die Änderung im generierten Changelog passend
  beschreiben; das Format muss die Prüfung in `.github/workflows/pr-title.yml` erfüllen.
- Erlaubte Typen: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `style`, `revert`.
  Scope ist optional; bevorzugt `app`, `cap` oder `release`. `feat` erhöht Minor,
  `fix`/`perf` Patch und `!` beziehungsweise `BREAKING CHANGE` Major.
- Bei Änderungen an der Benutzeroberfläche Screenshots der betroffenen Ansicht erstellen
  und in der PR-Beschreibung einbinden.
- Feature-PRs per Squash mit dem PR-Titel als Commit-Betreff mergen.
- `develop` → `main` und `main` → `develop` per Merge-Commit mergen, damit
  Conventional Commits und gemeinsame Historie erhalten bleiben.
- Hotfixes von `main` abzweigen und nach `main` mergen. Nach jedem Release/Hotfix
  `main` per PR nach `develop` zurückführen (z. B. `chore: sync main into develop`).
  Nach erfolgreicher Release-Veröffentlichung erstellt/aktualisiert die CI diesen
  Backmerge-PR automatisch. Ihn prüfen und per Merge-Commit mergen; kein Auto-Merge.
- Versionen und Changelogs verwaltet Release Please. Keine manuellen Versionsbumps
  in Feature-PRs. **Prepare Release** manuell auf `develop` starten und die
  Versions-PRs nach `develop` prüfen und mergen. Danach keine weiteren Features
  vor der Freigabe mergen. Prepare Release erstellt/aktualisiert auch den
  Freigabe-PR `develop` → `main`: zunächst als Entwurf, nach gemergten Versions-PRs
  automatisch zur Prüfung. Diesen PR mit den vorbereiteten Versionen per Merge-Commit mergen.
  Auf main nur vorbereitete Tags/Releases veröffentlichen, keine weiteren Versionscommits.
- Google baut und deployt das Docker-Image weiterhin von `main`; keinen zusätzlichen
  Docker-Publish-Workflow anlegen. Details und Einrichtung: `docs/releases.md`.

# Skills für PR-Abläufe

Die Skills liegen unter `.agents/skills/` (für Claude Code per Link
unter `.claude/skills/<name>` erreichbar). Sie basieren auf [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, `.agents/skills/LICENSE-tstack`) und sind auf dieses Repo angepasst.

- **„full send“** (`full-send`): Änderung selbstständig bis zum gemergten PR nach
  `develop` bringen, ohne Ticket. Merge per Squash, sobald das Merge-Gate besteht
  (Pflicht-Checks `CI result` und `Conventional Commit PR title` grün, Bots
  erledigt, Branch aktuell). Nie `--admin`, kein Auto-Merge, nie Release-PRs.
- **„full stop“** (`full-stop`): gleicher Ablauf, aber der PR wird **nie** gemergt.
  Er wird bis grün und mergebar betreut; gemergt wird per Hand.
- `cross-review`: Zweitreview durch ein anderes Modell als das implementierende,
  bei riskanten Änderungen (Auth, Rechte, Datenverlust, Schema, Kosten, große Diffs).
- Hilfsskills: `file-pr` (PR öffnen), `babysit-pr` (CI und Bots begleiten),
  `leaving-pr-comments` (Kommentare im Auftrag kennzeichnen).

# Oberfläche und Design

- `Design.md` ist die Referenz für neue und überarbeitete Ansichten. Nebenseiten
  nutzen `PageShell` (`app/components/page-shell.tsx`) mit rundem Zurück-Pfeil,
  Serifentitel und warmem Hintergrund, Farben aus `BuddyColors`
  (`app/constants/theme.ts`). Kein Textlink „Zur App“ als Zurück-Aktion.
- **Pro Ansicht gibt es genau einen Primärbutton** (grün, `PageButton` mit
  `variant="primary"`). Weitere Aktionen sind `secondary` (Sand) oder, bei
  unwiderruflichen Aktionen, `danger`. Mehrere gleichartige Einträge (z. B.
  Listenzeilen) bekommen keinen eigenen Primärbutton.
- Gesperrte Ansichten (`SignInRequiredScreen`) zeigen „Anmelden“ als einzige
  Primäraktion; Seiten, die per Push geöffnet werden, setzen `showBack`.

# Testzugang

Für lokale Tests kann folgender Benutzer verwendet werden:

- Nutzername: `user1@hwb.de`
- Passwort: `user1@hwb.deA`

Diese Zugangsdaten sind ausschließlich für die Testumgebung bestimmt.
