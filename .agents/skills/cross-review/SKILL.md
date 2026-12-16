---
name: cross-review
description: Lässt eine Änderung von einem anderen Modell prüfen als dem, das sie umgesetzt hat. Auslöser sind "cross review", "Zweitreview", "mit anderem Modell prüfen" oder ein Schritt in full-send und full-stop bei riskanten Änderungen.
---

# Cross-Review

Abgeleitet von `sol-loop` aus [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, siehe `../LICENSE-tstack`), aber nicht auf ein bestimmtes Modell festgelegt.

Ein zweites Modell prüft die Änderung vor oder nach dem Öffnen des PRs in einer
Schleife. Möglichst kleine Änderungen, um den Prüfer zufriedenzustellen;
Umfangserweiterungen abwehren. Wächst der Diff durch Review-Fixes spürbar,
sofort stoppen und den Nutzer fragen.

## Wann nötig

Bei Änderungen an Anmeldung, Rechten, Datenverlust, Nebenläufigkeit,
Datenbankschema/Migrationen, Kosten und Limits (z. B. Google-Maps-Budget) oder bei
großen Diffs, außerdem auf Wunsch des Nutzers. Nicht bei reiner Doku, Texten,
Formatierung oder trivialen Änderungen.

## Prüfer

- **Anderes Modell als das implementierende**, bevorzugt von einem anderen
  Anbieter (Implementierung mit Claude → ein GPT-/Codex-Modell, und umgekehrt).
  Nennt der Nutzer ein Modell, dieses verwenden. Der Prüfer ist reine Lesekraft
  und startet keine Subagenten; immer nur ein Prüfer.
- **In T3 Code:** einmal pro Thread `orchestrator_capabilities` aufrufen, dann
  `delegate_task` mit `role: "review"` und Zielmodell in `target`.
- **In Claude Code ohne T3-Werkzeuge:** Agent-Werkzeug mit abweichendem `model`.
- Ist das gewünschte Modell oder der Anbieter nicht verfügbar: das sagen und
  nachfragen. Nie stillschweigend auf dasselbe Modell oder eine andere Umgebung
  ausweichen und das nicht als Zweitreview ausgeben.

## Budget

Bis zu 3 Runden (bis zu 5 bei Anmeldung, Rechten, Datenverlust oder
Nebenläufigkeit oder auf Wunsch). Früher aufhören, wenn eine Runde nur Nits
enthält oder deine Änderungen nur Doku, Kommentare, Formatierung oder
überflüssige Tests betreffen.

## 1. Umfang

`git status --short` prüfen, fremde Änderungen aus dem Umfang halten (bei
Überschneidung nachfragen). Basis-Commit: `git fetch origin`, dann
`git merge-base HEAD origin/develop` (nur bei nicht committierter Arbeit `HEAD`).
Passende Prüfungen vor dem Review laufen lassen.

## 2. Review-Auftrag (Runde 1)

```
Nur Review. Nichts bearbeiten, committen, pushen, PRs kommentieren oder Subagenten starten.
Repo: <abs. Pfad>
Basis: <sha> (Diff mit `git diff <basis> [-- <pfade>]`, plus nicht verfolgte Dateien aus `git status --short`)
Absicht: <1-2 Sätze>
Nicht im Umfang: <Umfang>
Prüfungen: <Ergebnisse; fehlende oder bereits fehlschlagende nennen>

Umgebenden Code lesen. Echte Fehler, kaputte Aufrufer oder Abweichungen von der Absicht finden.
Stil nur, wenn er einen Fehler verbirgt. Kleinste Änderung bevorzugen.
Unnötigen Code, Guards und wertarme Tests nennen (löschen, kürzen oder zusammenführen).
Keine Tests für seltene Randfälle, UI-Politur oder Nits fordern. Einen Test nur fordern, wenn du die realistische Regression und den Grund nennst, warum vorhandene Prüfungen sie verpassen.

Schwere: blocker (Absicht verfehlt), should (echter Fehler, den Aufrufer treffen), nit (alles andere).
Antwortformat:
URTEIL: APPROVE oder CHANGES
S1 [blocker|should|nit] <datei>:<zeile> <Problem>. Fix: <Vorschlag>
```

## 3. Befunde bearbeiten

Jeden Befund und seine Schwere selbst prüfen. Seltene Randfälle, andere Pfade
oder bloße „Test ergänzen“-Wünsche sind Nits, egal wie sie etikettiert sind.

- **Zustimmung:** kleinster Fix (Löschen oder Verengen vor neuen Helfern,
  Caches oder Optionen), belegen. Dauerhaften Test nur bei erfüllter Testlatte.
- **Widerspruch:** mit konkretem Beleg antworten (`datei:zeile`, Test, Ausgabe).
- **Nit oder außerhalb des Umfangs:** in einer Zeile ablehnen und als Folgearbeit
  notieren.

Prüfungen und `git diff --shortstat <basis>` erneut ausführen.

## 4. Folgerunden

Nur wenn ein blocker oder should offen ist oder Verhaltenscode nach dem letzten
Review geändert wurde. Neuen Auftrag mit dem ursprünglichen Brief, behobenen oder
bestrittenen Punkten (mit Beleg) und dem Diff seit der letzten Runde senden.
Der Prüfer soll nur offene Befunde und geänderten Code prüfen und jede alte ID
als `resolved` oder `still open: <Grund>` markieren. Jede Folgerunde ist ein
neuer Auftrag, keine Nachricht an die alte.

## 5. Abschluss

- **Freigegeben:** keine offenen blocker oder should im aktuellen Diff.
- **Festgefahren oder Runden aufgebraucht:** beide Positionen in je 2-3 Zeilen
  zusammenfassen und den Nutzer entscheiden lassen. Das Rundenlimit ist keine
  Freigabe.

Während der Schleife nicht pushen. In die PR-Beschreibung (über die
Modellzeile) schreiben: `Zweitreview: <N> Runden mit <Modellname>. Urteil: freigegeben.`

Berichten: Runden, Modell, Diff vorher/nachher, was geändert wurde, abgelehnte
Befunde und ob gepusht wurde.
