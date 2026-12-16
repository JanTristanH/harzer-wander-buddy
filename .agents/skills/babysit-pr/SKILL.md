---
name: babysit-pr
description: Begleitet einen Pull Request durch CI und Review. Verwenden, wenn der Nutzer einen PR beobachten, überwachen oder "babysitten" will, und als Schritt in full-send und full-stop.
---

# PR betreuen

Basiert auf `babysit-pr` aus [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, siehe `../LICENSE-tstack`).

## Warten

Nie eine eigene Polling- oder `sleep`-Schleife schreiben. Pro PR ein Watcher:

- **In T3 Code:** Zuerst aktuelle Checks und Kommentare abarbeiten, dann
  `watch_pull_request` aufrufen und den Zug beenden. Vor Übergabe, Blocker oder
  Rückfrage `unwatch_pull_request` aufrufen.
- **Außerhalb von T3 Code:** `gh pr checks <nr> --watch` bzw. in Abständen
  `gh pr view <nr> --json statusCheckRollup,mergeStateStatus,reviewDecision`.
- Braucht ein Wecken keine Aktion, den Zug still beenden („läuft noch“ nie posten).
- Bei GraphQL-Limit (`gh api rate_limit --jq .resources.graphql`) auf REST
  ausweichen (`gh api repos/<owner>/<repo>/pulls/<n>` und
  `.../commits/<sha>/check-runs`).

## Checks und Reviews

- Nur auf Checks und Kommentare reagieren, die neuer als der letzte Push sind.
  Jeden Bot-Befund am Code prüfen, bevor etwas geändert wird, und echte Fehler
  von Flakes trennen (Flake: Job neu starten, `ci_rerun`; ansonsten `ci_logs`).
- Pflicht: `CI result` und `Conventional Commit PR title`. CI wählt Jobs nach
  geänderten Pfaden (`docs/ci-job-selection.md`); übersprungene Jobs sind kein Fehler.
- Falsch-Positive oder Wünsche ohne Mehrwert mit schriftlicher Begründung
  verwerfen und den Thread schließen (`leaving-pr-comments`).
- PR klein halten: jeden Fix belegen, dauerhaften Test nur bei erfüllter
  Testlatte, lieber Code löschen oder verengen. Wächst der PR durch
  Review-Fixes spürbar, sofort stoppen und den Nutzer fragen.
- Ein Titelfehler wird mit `gh pr edit <nr> --title "…"` behoben (die Prüfung
  läuft bei `edited` neu).

## Basis-Branch

- Vor „bereit“ oder Merge `git fetch` ausführen und `origin/develop` prüfen.
  Bei `BEHIND`, `DIRTY` oder neuen Basis-Commits an Dateien dieses PRs rebasen
  und neu prüfen (`--force-with-lease`).
- Macht ein anderer PR diesen überflüssig: Beobachtung beenden, berichten und
  vor dem Schließen fragen, außer das Schließen war freigegeben.

## Merge

Nur mergen, wenn `full-send` aktiv ist oder der Nutzer es ausdrücklich verlangt
(`gh pr merge <nr> --squash`, nie `--admin`, kein Auto-Merge). Sonst beobachten
beenden und melden, dass der PR bereit ist.
