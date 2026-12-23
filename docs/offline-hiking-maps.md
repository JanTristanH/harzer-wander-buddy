# Offline-Karten

Die Apps für Android und iOS zeigen heruntergeladene Karten direkt in der Hauptkarte, auf Tourkarten und in der kleinen Karte einer Stempelstelle. Eine eigene Offline-Ansicht gibt es nicht. Verwaltet werden die Karten unter „Offline-Karten“ (Kartenansicht oder Profil): laden, Fortschritt, abbrechen, aktualisieren, löschen.

## Wann die Offline-Karte erscheint

| Zustand | Karte |
| --- | --- |
| Internet erreichbar | Google Maps (Android) oder Apple Maps (iOS), unverändert |
| Kein Internet, mindestens eine Karte gespeichert | Gespeicherte Kacheln, gezeichnet mit MapLibre |
| Kein Internet, Ausschnitt nicht gespeichert | Graue Fläche, Marker und Hinweis |
| Kein Internet, keine Karte gespeichert | Google/Apple mit Hinweis |

- WLAN ohne Internetzugang zählt als „kein Internet“.
- Die App wechselt erst nach 1,5 Sekunden ohne Verbindung und erst nach 6 Sekunden stabiler Verbindung zurück (`useSteadyConnectivity`). So springt die Karte bei schwachem Empfang nicht.
- Ausschnitt, Auswahl, Detailblatt und Filter bleiben beim Wechsel erhalten.

## Aufbau

- `components/maps/map-primitives.native.tsx` entscheidet, welche Karte gezeichnet wird. Die Bildschirme verwenden weiter `MapView`, `Marker` und `Polyline`.
- `components/maps/offline-map-surface.tsx` wird erst bei Bedarf geladen. Es bietet dieselben Ref-Methoden, die die App nutzt.
- `offline-map-context.tsx` sammelt Marker und Linien ein. Sie werden als Kartenebenen gezeichnet, nicht als einzelne native Views. Nur Marker ohne Bild, etwa die Reihenfolge-Badges einer Tour, bleiben Views.
- `lib/offline-map-store.ts` hält Pakete und Download. Ein Download läuft weiter, wenn der Bildschirm verlassen wird.

## Quelle und Grenzen

Quelle ist OpenFreeMap. Die [Terms of Service](https://openfreemap.org/tos/) (Stand 19.12.2026, geprüft am 22.12.2026) erlauben je Download höchstens 3.000 Kacheln und 50 MB, höchstens vier parallele Abrufe und verlangen einen eindeutigen User-Agent. Ob übertragene oder entpackte Bytes gemeint sind, steht dort nicht. Die App zählt entpackte Bytes und hält damit beide Lesarten ein.

| Download | Kacheln | Übertragen | Gespeichert |
| --- | ---: | ---: | ---: |
| Gesamter Harz | 2.323 | etwa 33 MB (berechnet) | 46,7 MB (gemessen am 22.12.2026) |
| Brocken & Schierke | 81 | etwa 1,5 MB (berechnet) | 2,1 MB (gemessen am 22.12.2026) |

- **Umfang Harz:** Zoom 7 bis 14 im Umkreis von 2 km um alle Stempelstellen und Parkplätze, kleine Lücken geschlossen. Die Kachelliste erzeugt `app/scripts/generate-offline-map-assets.mjs` aus den CSV-Daten im Backend. Nach größeren Änderungen am Bestand neu ausführen.
- **Wächst der Harz über 50 MB:** Der Download bricht nicht ab. Er wird ohne die feinste Zoomstufe abgeschlossen (Zoom 13, vergrößerbar) und in der Verwaltung entsprechend gekennzeichnet.
- **Abbruch der Verbindung:** Geladene Kacheln bleiben bis zu sieben Tage erhalten. Der nächste Versuch setzt dort fort, solange OpenFreeMap denselben Kartenstand ausliefert.
- **Ältere Pakete** (Zoom 10 bis 14) bleiben nutzbar und werden beim Aktualisieren ersetzt.
- Keine großflächigen Testdownloads gegen den öffentlichen Dienst ausführen.

Die Quellenangabe (OpenStreetMap, OpenMapTiles, OpenFreeMap) steht sichtbar auf jeder Offline-Karte.

## Was offline fehlt

- Ortssuche, neue Routen und das Bearbeiten von Touren brauchen Internet.
- Eine Tour ist nur verfügbar, wenn sie in den letzten 14 Tagen geladen wurde.
- Höhenlinien und Satellitenbilder sind nicht enthalten.
- VoiceOver und TalkBack erreichen einzelne Marker auf der Offline-Karte nicht. Die Punkte lassen sich über die Kartensuche auswählen.
- Tragen in einer Gruppe viele Marker eigene Nummern, erscheinen sie bei dichter Lage erst beim Hineinzoomen.

## Prüfung am 22. Dezember 2026

- **Android 15 (Emulator, Entwicklungs-Build):** Harz und Brocken geladen. Flugmodus und WLAN ohne Internetzugang geprüft, auch nach App-Neustart. Der Emulator hat keine Google-Play-Dienste, die Google-Karte war deshalb nicht sichtbar.
- **iPhone 17 (Simulator, iOS 27.2, Release-Bundle):** Wechsel zwischen Apple Maps und Offline-Karte mehrfach auf Hauptkarte, Tour und Tour-Editor. Der Simulator hat keinen Flugmodus; der Netzzustand wurde im Test-Bundle vorgegeben.
- **Offen:** echte Geräte, eigener Standort auf der Offline-Karte und Tempo auf älteren Android-Geräten.

![Offline-Karte des Harzes](screenshots/offline-karten/android_harz.png)
