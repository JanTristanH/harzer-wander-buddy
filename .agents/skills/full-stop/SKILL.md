---
name: full-stop
description: Auslöser ist "full stop", auch als abschließendes "Full stop." mit Nachdruck. Bringt eine Änderung ohne Ticket bis zum fertigen, grünen PR nach develop und merged ihn nie.
---

# Full Stop

Basiert auf `full-stop` aus [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, siehe `../LICENSE-tstack`), angepasst an dieses Repo.

Führe die Aufgabe selbstständig aus, bis der PR bereit zum Mergen ist.
**Merge ihn nie.** Gleicher Ablauf wie `full-send`, nur ohne Merge.

## Rahmen und Schutzregeln

- **Kein Ticket.** Nie nach Ticketnummern fragen oder welche verwenden
  (`AGENTS.md`).
- Du darfst auf dem eigenen Branch committen, pushen, rebasen und mit
  `--force-with-lease` pushen.
- Nachweis-Läufe (Tests, App, Browser, Simulator, Dev-Server) ohne Nachfrage.
- **Niemals** mergen, Auto-Merge aktivieren, in eine Merge-Queue stellen, auf
  `develop`/`main` pushen oder das Mergen delegieren. Vorhandenen Auto-Merge
  und Queue-Eintrag vor dem Start und vor jedem Push entfernen
  (`gh pr merge <nr> --disable-auto`).
- Keine Versionsbumps und keine Changelog-Änderungen (Release Please).

## Ablauf

1. **Änderung fertigstellen:** Branch `<typ>/<kurzer_name>` von aktuellem
   `develop` (`feature/`, `bugfix/`, `docu/`, Kleinbuchstaben, Unterstriche,
   ohne Ticketnummer). Kleinstmögliche Änderung; bei UI `Design.md`.
2. **Nachweis:** Wie in `full-send` Schritt 2: direkt belegen, passende
   Prüfungen laufen lassen, temporäre Repro-Tests löschen.
3. **Zweitreview, wenn nötig:** `cross-review` bei Auth, Rechten, Datenverlust,
   Nebenläufigkeit, Datenbankschema, Abrechnung/Kosten oder großen Diffs.
4. **PR öffnen:** Mit `file-pr` (echter PR nach `develop`, Conventional-Commits-
   Titel, Screenshots bei UI-Änderungen), anschließend `link_pull_request`.
5. **Bis bereit betreuen:** `babysit-pr` (`watch_pull_request`), Fixes vor dem
   Push belegen.
6. **Am Gate anhalten:** Live auf GitHub prüfen, dass der PR offen, aktuell zu
   `develop`, mergebar, kein Draft/`WIP:` ist, Auto-Merge aus ist, Pflicht-Checks
   (`CI result`, `Conventional Commit PR title`) grün sind und Review-Bots und
   menschliche Anmerkungen erledigt sind. Dann `unwatch_pull_request` und
   übergeben.

## WIP bei Gegenwind

Widerspricht der Nutzer bei einem offenen PR, fordert Änderungen oder stellt
den Diff infrage, sofort vor dem Untersuchen auf WIP setzen:

1. In Entwurf umwandeln (`gh pr ready --undo`) und `WIP: ` in den Titel setzen,
   aber **hinter** `type(scope): `, weil die Titelprüfung sonst fehlschlägt:
   `fix(app): WIP: Beschreibung`.
2. Prüfen, dass Auto-Merge aus ist und der PR nicht in einer Queue steht.
   (Bereits gemergt oder geschlossen: sofort stoppen und berichten.)
3. Draft und `WIP:` behalten, solange iteriert wird. Nach der Lösung und dem
   Push `WIP: ` entfernen und `gh pr ready` ausführen, damit CI und Bots laufen,
   dann erneut am Gate anhalten.

## Übergabe und Blocker

Bericht: PR-Link, Head-SHA, Zustand (bereit / wartet auf menschliche Freigabe /
blockiert), Nachweis, Review-Ergebnis, Risiken und die ausdrückliche Bestätigung,
dass der PR offen und **nicht gemergt** ist sowie ob Draft/WIP. Bei einem Blocker
(nicht belegbar, unklares Ziel, überholter PR, Aktion außerhalb des Auftrags)
die Beobachtung beenden und mit dem Fragewerkzeug fragen (Empfehlung zuerst).
Nie nach einem Ticket fragen.
