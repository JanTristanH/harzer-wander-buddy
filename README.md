# Harzer-Wander-Buddy

[Gitflow, automatische Versionierung und Release-Einrichtung](docs/releases.md)


|Harzer Wanderbuddy for stamp collecting|![Logo](https://www.harzer-wander-buddy.de/assets/images/BuddyWithMapNoBG.webp)|
|-----|-----|

## Purpose

This app is intended to help plan your route and collect all 222 stamps.

## Key features

### Tour planning

Plan a tour including known parking locations within the Harzer Wanderbuddy.

### Automatic tour planning

Have tow hours to spare and don't know which tour you could do? No worries, our automatic tour planning is here to save the day! 

### Overview map

The Harzer Wanderbuddy offers an easy to use map, that displays the stamps in a way you can actually use. With their numbers and if you have visited it.

### Badge progress overview

Get an overview of the progress of your badges. Even the more complicated ones, requiring specific places to be visited are tracked down easily"

### Friends (planned)

Plan and share tours with your friends in a way, you can keep track the progress of each one of you.  

## Wettbewerbsanalyse

[App-Store-Rezensionen und Funktionsabgleich](docs/research/app-store-review-audit.md): Probleme, gelobte Funktionen, aktueller Code- und Planungsstand sowie priorisierte Folgeaufgaben. Das [Belegregister](docs/research/app-store-review-evidence.md) enthält die 33 ausgewählten Rezensionen und die Grenzen der Auswertung.

## Produkt- und Preisstrategie

Die [Preisstrategie](founder/pricing-strategy.md) beschreibt die kostenlose Basis, die Tourenautomatik als Premiumfunktion und gemeinsam mit Freunden nutzbare Urlaubspässe und Jahresabos. Sie enthält die Zielgruppen, den geprüften Funktionsstand und die Kostenbasis. Preise und Passregeln sind als Vorschläge beziehungsweise bestätigte Entscheidungen gekennzeichnet.

## PR-Previews

Live-Web-App und passende Android-APK pro PR-Commit auf GCP Cloud Run:
[Einrichtung und Demo mit `codex/abzeichenalbum`](docs/pr-previews.md).

## Docker image

[here](https://github.com/JanTristanH/harzer-wander-buddy/pkgs/container/hwb)

Das Produktionsimage deployt das PostgreSQL-Schema standardmäßig vor dem
Serverstart. `DEPLOY_ON_START=false` setzt einen erfolgreichen separaten
Migrationsjob vor jedem Release voraus. Start und Migrationsjob sperren die
CAP-Objekte zugleich für die [Supabase Data API](docs/data-api-access-review.md). Modell-Kompilation, Image-Inhalt und
Messwerte: [Docker-/Performance-Dokumentation](docs/performance/backend-docker.md).
App-Start, gemeinsame Abfragen und Offline-Caches:
[App-Performance-Prüfung](docs/performance/app-startup-cache.md).

## Technical README

[here](./backend/hwb/README.md)

> Information on the `@sap/cap-cds` license [here](https://answers.sap.com/questions/13018451/cap-runtime-license.html)


## Starting the Project for development

## backend
````
npm run watch:basic --prefix backend/hwb
````

````
npm run web:basic --prefix app
````
