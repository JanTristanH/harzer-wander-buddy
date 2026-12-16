---
name: file-pr
description: Öffnet einen knappen Pull Request nach develop ohne Ticket. Verwenden, wenn der Nutzer einen PR öffnen, anlegen oder erstellen will, und als Schritt in full-send und full-stop.
---

# PR öffnen

Basiert auf `file-pr` aus [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, siehe `../LICENSE-tstack`).

## Vorher

- Prüfen, ob für den Branch schon ein PR existiert (`gh pr list --head <branch>`).
- Diff lokal gegen `origin/develop` lesen und mit dem Ziel abgleichen. Der PR
  zielt auf `develop` (Ausnahme nur auf ausdrücklichen Wunsch: Hotfix nach `main`).
- Branch heißt `<typ>/<kurzer_name>`, ohne Ticketnummer. **Kein Ticket
  erfragen, verlinken oder erfinden.**

## Titel

Der Titel wird beim Squash zum Commit-Betreff und muss die Prüfung in
`.github/workflows/pr-title.yml` bestehen: `type(scope): Beschreibung`.

- Typen: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`,
  `chore`, `style`, `revert`. Scope bevorzugt `app`, `cap` oder `release`.
  `!` nur bei inkompatiblen Änderungen.
- Deutsch, kurz, im Changelog lesbar, sagt, **warum** die Änderung zählt. Beispiele
  aus der Historie: `fix(app): Tourenplanung nach dem Speichern mit „Fertig“ abschließen`,
  `fix(cap): Google-Maps-Aufrufe pro Monat begrenzen`.
- Reine Skill-, Doku- oder Prozessänderungen: `docs` oder `chore`, damit kein
  Release entsteht.

## Beschreibung (Deutsch)

Mit dem Problem aus Sicht der Nutzer beginnen, danach die Lösung in wenigen
Sätzen. Keine Inventarliste geänderter Funktionen.

SCHLECHT: „`buildX` entfernt, `useY` ersetzt, Prop `z` umbenannt …“
GUT: „Nach dem Speichern wirkte „Bearbeiten“ wie ein weiterer Pflichtschritt.
Jetzt führt **Fertig** direkt zur Tourenübersicht.“

Aufbau:

```md
## Problem
…
## Änderung
…
## Prüfung
Wie belegt (Befehl und Ergebnis, Vorher/Nachher, Szenario). Wenn kein dauerhafter
Test die Testlatte erfüllt: „Tests behalten: keine“ und den Nachweis zeigen.
```

- **UI-Änderungen:** Screenshots der betroffenen Ansicht einbinden (Pflicht laut
  `AGENTS.md`). Dateien unter `docs/screenshots/` committen und per
  `?raw=true`-Link auf den Commit einbetten, wie in früheren PRs.
- Zweitreview mit `cross-review`: eine Zeile mit Modell, Runden und Urteil in
  „Prüfung“.
- Letzte Zeile: Modell und Harness, z. B. `Erstellt mit <Modell> in <Harness>.`
  (lesbarer Modellname laut Harness, nie das Modell eines anderen nennen).
  Wenn die Umgebung eine Attributionszeile vorgibt, diese ans Ende setzen.
- Den Preview-Block `<!-- hwb-pr-preview:… -->` nie von Hand anlegen oder ändern.

Vor dem Absenden Titel, Beschreibung und Anhänge auf Geheimnisse und
Privates prüfen (Testzugang aus `AGENTS.md` gehört nicht in PRs).

## Öffnen

Echten PR öffnen, **keinen Entwurf**, damit Bots laufen. In T3 Code mit
`pull_request_create` (verknüpft automatisch), sonst `gh pr create --base develop`
und danach `link_pull_request`. Scheitert `gh pr create` am GraphQL-Limit:
`gh api repos/<owner>/<repo>/pulls -f title=… -f head=… -f base=develop -F body=@<datei>`.

Wenn auch betreut werden soll, weiter mit `babysit-pr`. Zusätzliche PR-Kommentare
nur, wenn sie dem Auftrag dienen, dann mit `leaving-pr-comments`.
