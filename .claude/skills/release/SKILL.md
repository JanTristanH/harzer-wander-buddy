---
name: release
description: Führt den kompletten Gitflow-Release des Harzer Wander Buddy durch (Prepare Release auf develop, Versions-PRs mergen, Freigabe-PR develop → main per Merge-Commit, Releases-Workflow, Backmerge main → develop). Verwenden, wenn der Nutzer einen Release, "Gitflow", "neuen PR auf main" oder einen "Backmerge" verlangt.
---

# Release (Gitflow)

Maßgebliche Quelle ist `docs/releases.md`; dieser Skill ist der Ablauf in Reihenfolge samt Stolperstellen. Alle Befehle mit `gh` im Repo `JanTristanH/harzer-wander-buddy`.

## Grundregeln

- Versionen und Changelogs verwaltet Release Please. Keine manuellen Versionsbumps.
- **Squash** für Versions-PRs und Feature-PRs (Titel = Commit-Betreff, Conventional Commits).
- **Merge-Commit** (nie squashen, nie Auto-Merge) für `develop` → `main` und `main` → `develop`.
- Auf `main` und `develop` nie direkt pushen; Pflichtprüfungen: App Jest tests, Backend CAP tests, Release automation tests, PR-Titel.
- Das lokale Arbeitsverzeichnis kann uncommittete Änderungen enthalten. Für Release-Hilfs-PRs einen separaten Worktree von `origin/develop` verwenden (`git worktree add -b <branch> ../<ordner> origin/develop`) und danach entfernen.
- Branch-Namen in diesem Repo meist ohne Ticketnummer (z. B. `docs/release_skill`). Fragt der Nutzer ausdrücklich „ohne Ticket“, nicht nachfragen.

## 0. Ausgangslage prüfen

```bash
git fetch origin
git log --oneline origin/develop..origin/main   # muss leer sein (main bereits in develop)
git log --oneline origin/main..origin/develop   # Inhalt des Releases
gh pr list --state open --limit 30
```

- Ist `main` nicht in `develop`: zuerst den offenen Backmerge-PR (`chore: sync main into develop`) per Merge-Commit mergen.
- Bekannte Features, die der Nutzer noch „mitnehmen“ will, **vor** den Versions-PRs nach `develop` mergen lassen. Siehe Stolperstelle „Nachzügler“.

## 1. Prepare Release starten

```bash
gh workflow run "Prepare Release" --ref develop
gh run list --workflow "Prepare Release" --limit 3
gh run watch <run-id> --exit-status
```

- Concurrency-Gruppe `prepare-release-develop`: Läufe werden hinter laufenden Push-Läufen eingereiht, ein neuer Lauf verdrängt wartende ältere. Das ist normal.
- Der Lauf führt die volle CI aus, lässt Release Please die Versions-PRs (`chore(develop): release app X` / `release cap Y`) erstellen und legt den Freigabe-PR `chore(release): promote develop to main` als Entwurf an.
- Nur der **manuelle** Lauf (`workflow_dispatch`) aktualisiert Versions-PRs. Push-Läufe führen nur Tests aus.

## 2. Versions-PRs mergen

```bash
gh pr view <nr> --json mergeable,mergeStateStatus,files
gh pr checks <nr>
gh pr merge <nr> --squash --subject "chore(develop): release app X (#<nr>)" --body ""
```

- Inhalt prüfen: nur `.release-please-manifest.json`, `CHANGELOG.md`, `package.json`, `package-lock.json` der jeweiligen Komponente.
- Erst mergen, wenn alle Prüfungen grün sind.
- Flaky `app-announcement-host`-Test („reconnect refreshes a cached announcement…“): fehlgeschlagenen Job neu starten (`gh run rerun <run-id> --failed`), wenn der Versions-PR nur Versionsdateien ändert.

## 3. Konflikt im Versions-PR beheben

Wird ein Versions-PR nach dem Merge des anderen `CONFLICTING`/`DIRTY` (Konflikt in `.release-please-manifest.json`), baut Release Please den Branch nicht neu auf. Dann:

```bash
git fetch origin
git worktree add ../hwb-rp -b rp-fix origin/release-please--branches--develop--components--<app|cap>
cd ../hwb-rp && git merge --no-commit origin/develop
# Manifest auflösen: beide neuen Versionen behalten, Dateiende mit Zeilenumbruch
git add .release-please-manifest.json && git commit -m "Merge develop into release-please branch"
git push origin HEAD:release-please--branches--develop--components--<app|cap>
git diff origin/develop --stat   # darf nur die Dateien der einen Komponente zeigen
```

Danach CI abwarten (~8 min) und mergen. Alternativ den Versions-PR schließen und **Prepare Release** neu starten.

## 4. Nachzügler nach dem Versionsbump (`release-refresh`)

Landet nach dem Merge eines Versions-PR noch ein PR mit Änderungen der Komponente (`app/` bzw. `backend/hwb/`), bleibt der Freigabe-PR Entwurf („Nach dem Versionsbump wurden App-/CAP-Dateien geändert“). Release Please wartet dann auf das Tag und erstellt keinen neuen Versions-PR.

Lösung (siehe „Vorbereitete Version aktualisieren“ in `docs/releases.md`): PR nach `develop`, der **nur** `<komponente>/CHANGELOG.md` ändert:

```markdown
### Nachträge

* **cap:** Beschreibung ([#193](https://github.com/JanTristanH/harzer-wander-buddy/issues/193)) ([<kurz-sha>](https://github.com/JanTristanH/harzer-wander-buddy/commit/<voll-sha>))

<!-- release-refresh: <vollständige-SHA-des-Nachzüglers> -->
```

- Abschnitt unter der vorbereiteten Version einfügen (vor dem nächsten `## [`), genau eine `release-refresh`-Zeile pro Komponente.
- SHA = letzter Commit, der die Komponente ändert (muss Nachfahre des Versionsbumps und Vorfahre von `HEAD` sein; danach darf sich die Komponente außerhalb des Changelogs nicht mehr ändern).
- Lokal prüfen: `node -e 'const {inspectPreparation}=require("./scripts/prepare-promotion-pr.cjs"); const r=inspectPreparation(); console.log(r.changedAfterPreparation, r.refreshed.map(x=>x.path))'` (nach `git fetch origin`).
- PR-Titel z. B. `docs(cap): <Änderung> als Nachtrag zu CAP X.Y.Z`; Squash-Merge, anschließend **Prepare Release** erneut starten.

Besser vermeiden: Wünscht der Nutzer ein weiteres Feature im Release, den PR vor dem Merge der Versions-PRs mergen und dann **Prepare Release** erneut starten.

## 5. Freigabe-PR nach main

```bash
gh run watch <prepare-run-id> --exit-status
gh pr view <nr> --json isDraft,mergeStateStatus,title,body   # Entwurf = false, CLEAN
gh pr checks <nr>
gh pr merge <nr> --merge
```

- Der PR (Titel `chore(release): promote develop to main (App X, CAP Y)`) ist erst nach gemergten Versions-PRs, erfolgreicher CI und gültigen Nachträgen kein Entwurf mehr.
- Prüfen: Body listet App- und CAP-Version, Changelog und alle Nachträge.
- **Merge-Commit**, nicht squashen. Der Merge startet Googles Docker-Build.

## 6. Releases-Workflow und Backmerge

```bash
gh run list --workflow Releases --limit 2
gh run watch <run-id> --exit-status
gh release list --limit 3                      # app-vX / cap-vY vorhanden?
gh pr list --base develop --head main --state open
```

- Der Workflow **Releases** (auf `main`) veröffentlicht `app-vX.Y.Z` / `cap-vX.Y.Z` und erstellt den Backmerge-PR `chore: sync main into develop`.
- Checks des Backmerge-PR abwarten, dann `gh pr merge <nr> --merge` (kein Squash, kein Auto-Merge).
- Abschluss prüfen: `git fetch origin && git merge-base --is-ancestor origin/main origin/develop`.

## 7. Abschluss

- Hilfs-Worktrees und lokale Hilfsbranches entfernen (`git worktree remove --force <pfad>`, `git branch -D <branch>`).
- Native Builds werden nie automatisch gestartet und nie vom Agenten: nur erwähnen, siehe „Nächster App-Build“.
- Dem Nutzer berichten: veröffentlichte Versionen, gemergte PRs, aufgetretene Probleme und offene Punkte.

### Nächster App-Build

Im Bericht sagen, ob sich ein Build lohnt, und den Befehl mitgeben. Nötig ist er bei neuer Runtime oder wenn Tester die App-Änderungen über die Stores bekommen sollen. Ändert der Release nur CI, Doku oder Backend, davon abraten.

```bash
gh workflow run native-build.yml --repo JanTristanH/harzer-wander-buddy --ref main \
  -f platform=all -f profile=production -f play_closed_test=true -f testflight=true
```

- Nur eine Plattform: `platform=android` mit `play_closed_test` oder `platform=ios` mit `testflight`, die andere Option weglassen. Vorher muss der Google-Cloud-Build des Backends für den `main`-Commit erfolgreich sein, sonst bricht der Workflow ab.
- Hat der Nutzer gestartet und bittet um Kontrolle: Lauf und Meldungen mit `gh run view <run-id>` lesen. Bei iOS außerdem in `app` nach `npm ci` mit `npx eas-cli@latest workflow:runs --workflow testflight.yml` prüfen, ob der EAS-Workflow „TestFlight“ für genau diesen Upload lief (Startzeit nach dem Upload, nicht manuell ausgelöst) und erfolgreich war; er gibt den Build an „Extern“ und reicht ihn zur Beta-Prüfung ein.
- War der iOS-Upload erfolgreich, aber dieser Lauf fehlt oder scheitert: nicht neu bauen; der Nutzer fügt den Build in App Store Connect unter **TestFlight → Extern → Builds** hinzu und reicht ihn zur Beta-Prüfung ein.
- Nach dem ersten echten Lauf den Stand „noch nicht live getestet“ in `docs/releases.md` anpassen.

## Hotfixes

Von `main` abzweigen, nach `main` mergen, vorbereitete Version zuvor nötig. Danach Backmerge wie in Schritt 6. Details in `docs/releases.md`.
