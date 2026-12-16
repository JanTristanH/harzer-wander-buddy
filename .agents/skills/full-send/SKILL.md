---
name: full-send
description: Auslöser ist "full send". Bringt eine Änderung ohne Rückfragen von der Arbeitskopie bis zum gemergten PR nach develop, ohne Ticket.
---

# Full Send

Basiert auf `full-send` aus [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, siehe `../LICENSE-tstack`), angepasst an Gitflow und Regeln dieses Repos.

Führe die Aufgabe selbstständig von der aktuellen Arbeitskopie bis zum
gemergten PR aus. Diese Autonomie gilt nur, wenn der Nutzer ausdrücklich
„full send“ sagt. Ohne Merge: `full-stop`.

## Rahmen

- **Kein Ticket.** Weder nach Ticketnummern fragen noch welche erfinden oder
  in Branch, Titel oder Beschreibung aufnehmen (siehe `AGENTS.md`).
- Nur PRs **nach `develop`** (Feature, Fix, Docs). Release-PRs
  (`develop` → `main`, `main` → `develop`, Release-Please-Versions-PRs) nie
  mit diesem Skill mergen; die gehen per Merge-Commit und nach Prüfung durch
  den Nutzer.
- Keine Versionsbumps und keine Änderungen an Changelogs (Release Please).

## Erlaubt

- PR mergen, sobald das Merge-Gate besteht: `gh pr merge <nr> --squash`
  (Commit-Betreff = PR-Titel, Beschreibung nicht als Commit-Text). Nie
  `--admin`, kein Auto-Merge.
- Den eigenen Branch nach einem Rebase mit `--force-with-lease` pushen.
- Für den Nachweis nötige Tests, App-, Browser-, Simulator- oder
  Dev-Server-Läufe ohne Nachfrage starten. Das hebt „erst fragen“-Regeln auf,
  nicht Repo-Regeln dazu, wie getestet wird.

## Ablauf

1. **Änderung fertigstellen:** Auf `develop` (nach `git fetch`) einen Branch
   `<typ>/<kurzer_name>` anlegen (`feature/`, `bugfix/`, `docu/`, Kleinbuchstaben,
   Unterstriche, keine Ticketnummer). Kleinstmögliche Änderung; bei UI-Arbeit
   `Design.md` beachten.
2. **Nachweis:** Jede Änderung direkt belegen: Vorher/Nachher, passende
   Repo-Prüfungen (`cd app && npm test`, `npm run lint`; Backend:
   `cd backend/hwb && npm test`; Zuordnung Pfad → CI-Job in
   `docs/ci-job-selection.md`) oder bei UI/Laufzeit die laufende App.
   Temporäre Repro-Tests wieder löschen, außer sie erfüllen die Testlatte des
   Repos.
3. **Zweitreview, wenn nötig:** Bei Änderungen an Auth, Rechten, Datenverlust,
   Nebenläufigkeit, Datenbankschema, Abrechnung/Kosten oder großen Diffs
   `cross-review` ausführen (anderes Modell als das implementierende).
   Triviale und reine Doku-Änderungen brauchen es nicht.
4. **PR öffnen:** Mit `file-pr`: auf aktuelles `develop` rebasen, echten PR (kein
   Draft) nach `develop` mit Conventional-Commits-Titel öffnen, bei UI-Änderungen
   mit Screenshots. Danach den PR in T3 Code mit `link_pull_request` verknüpfen.
5. **Bis grün betreuen:** `babysit-pr` (`watch_pull_request` in T3 Code). Fixes
   vor dem Push belegen.
6. **Mergen:** Wenn das Merge-Gate besteht, `gh pr merge <nr> --squash`. Danach
   auf GitHub prüfen, dass der PR als gemergt angezeigt wird, und
   `unwatch_pull_request` aufrufen.
7. **Bericht:** PR-Link, Merge-Commit, Nachweis und selbst getroffene
   Entscheidungen.

## Merge-Gate

Alles gilt für den neuesten Commit:

- Der Nachweis deckt jede Änderung im Diff ab.
- Pflicht-Checks sind grün (`CI result`, `Conventional Commit PR title`),
  Review-Bots sind fertig (jeder Befund behoben oder mit Begründung
  verworfen).
- Keine menschliche Review fordert noch Änderungen.
- Der Branch ist aktuell zu `develop` und mergebar (`BEHIND`/`DIRTY` →
  rebasen und neu prüfen).
- Der PR zielt auf `develop` und ist kein Release-PR.

## Rückfragen

Bei einem Blocker (Änderung nicht belegbar, Gate nicht erfüllbar, unklares Ziel,
überholter PR, Aktion außerhalb des Auftrags wie Produktivdaten löschen) die
Beobachtung beenden (`unwatch_pull_request`) und mit dem Fragewerkzeug des
Harness fragen: PR-Link, Blocker, Optionen (Empfehlung zuerst). Alles andere
selbst entscheiden und im Bericht auflisten. Nie nach einem Ticket fragen.
