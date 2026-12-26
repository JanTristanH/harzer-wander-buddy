# Offline-Karten

Die Apps für Android und iOS zeigen heruntergeladene Karten direkt in der Hauptkarte, auf Tourkarten und in der kleinen Karte einer Stempelstelle. Eine eigene Offline-Ansicht gibt es nicht. Verwaltet werden die Karten unter „Offline-Karten“ (Kartenansicht oder Profil): laden, Fortschritt, abbrechen, aktualisieren, löschen.

## Kartenansicht wählen

Auf der Hauptkarte öffnet das Ebenen-Symbol neben „Filter“ die Auswahl. Sie wirkt sofort, bleibt auf dem Gerät gespeichert und gilt nur für die Hauptkarte. Tourkarten und die kleine Karte einer Stempelstelle zeigen weiter die Standardkarte oder ohne Netz die Offline-Karte.

| Ansicht | Android | iOS | Web |
| --- | --- | --- | --- |
| Standard | Google Maps | Apple Maps | OpenFreeMap / OpenStreetMap in vier Stilen |
| Satellit (mit Orts- und Straßennamen) | Google Maps `hybrid` | Apple Maps `hybrid` | nicht verfügbar |
| Gelände (Relief und Höhenlinien) | Google Maps `terrain` | nicht verfügbar | nicht verfügbar |
| Offline-Karte | gespeicherte Karte | gespeicherte Karte | nicht verfügbar |

- Googles Geländekarte zeigt Höhenlinien nur in mittleren Zoomstufen. Nah herangezoomt bleibt die Schattierung (geprüft am 26.12.2026).
- Apple Maps hat keinen Geländetyp. `react-native-maps` würde bei `terrain` auf iOS ohne Hinweis die Standardkarte zeigen, deshalb fehlt der Eintrag dort.
- Im Web gilt dieselbe Einstellung wie unter „Profil → Erweiterte Einstellungen → Kartenstil“, also auch für Tourkarten.
- **Auswahl und Automatik:** Gespeichert wird nur, was jemand antippt (`lib/map-view-preference.ts`). Ohne Netz springt eine gespeicherte Karte ein; danach kehrt die gewählte Ansicht zurück. Eine bewusst gewählte Offline-Karte bleibt auch mit Internet.
- Ohne gespeicherte Karte führt „Offline-Karte“ zum Download. Satellit und Gelände sind ohne Netz gesperrt und begründet.
- Wird die letzte Karte gelöscht, erscheint wieder Standard. Nach einem neuen Download gilt die Auswahl „Offline-Karte“ weiter.

## Wann die Offline-Karte erscheint

| Zustand | Karte |
| --- | --- |
| Internet erreichbar | Gewählte Ansicht, ab Werk Google Maps (Android) oder Apple Maps (iOS) |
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
- Höhenlinien und Satellitenbilder sind in den gespeicherten Karten nicht enthalten.
- VoiceOver und TalkBack erreichen einzelne Marker auf der Offline-Karte nicht. Die Punkte lassen sich über die Kartensuche auswählen.
- Tragen in einer Gruppe viele Marker eigene Nummern, erscheinen sie bei dichter Lage erst beim Hineinzoomen.

## Prüfung der Kartenansicht am 26. Dezember 2026

- **Android 15 (Preview-APK, Emulator mit Hardware-Grafik), angemeldet:** alle vier Ansichten, Neustart und Flugmodus. Ausschnitt, ausgewählter Marker, Filter und eigener Standort blieben erhalten.
- **iPhone 17 (Simulator, iOS 27.2, Release-Bundle), ohne Anmeldung:** Standard, Satellit, Offline-Karte und Neustart. Den Netzverlust gab das Test-Bundle vor.
- **Standort auf Android:** In jeder Ansicht fragt die App nur bei sichtbarer Karte Positionen ab. Nach dem Wechsel zum Profil, auch nach Ab- und Wiederanmeldung, und im Hintergrund war laut `dumpsys location` und Play-Diensten keine Anfrage mehr aktiv.
- **Offen:** echte Geräte.

## Prüfung am 22. Dezember 2026

- **Android 15 (Emulator, Entwicklungs-Build):** Harz und Brocken geladen. Flugmodus und WLAN ohne Internetzugang geprüft, auch nach App-Neustart. Der Emulator hat keine Google-Play-Dienste, die Google-Karte war deshalb nicht sichtbar.
- **iPhone 17 (Simulator, iOS 27.2, Release-Bundle):** Wechsel zwischen Apple Maps und Offline-Karte mehrfach auf Hauptkarte, Tour und Tour-Editor. Der Simulator hat keinen Flugmodus; der Netzzustand wurde im Test-Bundle vorgegeben.
- **Offen:** echte Geräte, eigener Standort auf der Offline-Karte und Tempo auf älteren Android-Geräten.

![Offline-Karte des Harzes](screenshots/offline-karten/android_harz.png)

## Stempelbilder (iOS und Android)

Die Titelbilder der Stempelstellen 1 bis 222 lädt die App von selbst (`lib/stamp-image-download.ts`):

- **Umfang:** 222 Bilder, 2.799.148 Byte (rund 2,8 MB), im Mittel 12,6 kB. Gemessen am 26. Dezember 2026 an den ausgelieferten 256-px-Vorschauen der Website, ohne HTTP-Overhead.
- **Start:** acht Sekunden, nachdem der Katalog vorliegt und die App im Vordergrund ist. Ein Bild nach dem anderen.
- **Netz:** nur ohne mobile Daten und ohne andere getaktete Verbindung (NetInfo `isConnectionExpensive`). Ein unbekannter Zustand zählt als getaktet.
- **Unterbrechung:** Netzwechsel, Hintergrund und drei Fehler in Folge beenden den Lauf ohne Meldung. Der nächste ergänzt nur fehlende Bilder. „Abbrechen“ gilt bis zum nächsten App-Start.
- **Löschen:** schaltet das automatische Laden dauerhaft aus, ein Download von Hand wieder ein.

Sonderstempel und der Download über mobile Daten bleiben eine Aktion von Hand. Nach dem ersten erfolgreichen Kartendownload bietet „Offline-Karten“ die öffentlichen Titelbilder einmal pro Gerät an. „Nein, danke“ schließt das Angebot. Die Verwaltung bleibt auch ohne Karte erreichbar. Bilder und Karten haben getrennte Fortschrittsanzeigen, Abbrüche und Löschaktionen.

Ein gemeinsames Paket umfasst die eindeutigen Titelbilder aller aktuell gültigen Stempelstellen mit Website-Vorschau. Das vermeidet doppelte Downloads bei überlappenden Ausschnitten und deckt die ganze Liste ab. Messung mit dem Website-Generator (Stand a9fb0e8, Sharp, 256 px, WebP-Qualität 75) über alle 276 Quelldateien: 3.385.886 statt 81.579.079 Byte. Die Schätzung rechnet mit rund 12,3 kB pro fehlendem Bild, ohne HTTP-Overhead. Katalogumfang und Dateigrößen variieren. Der belegte Speicher zeigt die tatsächlichen Bildbytes.

- Nur Website-Titelbilder, keine Anhänge, zusätzlichen Galeriefotos oder Nutzerfotos. Der Katalog enthält den Bildnachweis auch für erstmals offline geöffnete Details. Online stehen die normalen Auflösungen zur Verfügung.
- Der normale Disk-Cache von expo-image kann verdrängt werden. Explizit geladene Vorschauen liegen deshalb wie die Karten im Dokumentverzeichnis. Sie sind öffentlich und bleiben bei Abmeldung auf dem Gerät. Die App verwendet dafür keine Zugangsdaten.
- Bei Abbruch, Netzverlust und Wechsel in den Hintergrund bleiben vollständige Bilder erhalten. Die App prüft die WebP-Länge vor dem Umbenennen und verwirft temporäre Dateien beim nächsten Einlesen. Unter 10 MB freiem Speicher stoppt der Download.
- „Fehlende Bilder laden“ ergänzt fehlende Dateien. „Bilder aktualisieren“ prüft gespeicherte Dateien mit If-None-Match, ersetzt Änderungen und entfernt entfallene URLs sowie Antworten mit 404 oder 410. Diese Prüfung ist manuell, damit keine unerwarteten mobilen Downloads entstehen.
