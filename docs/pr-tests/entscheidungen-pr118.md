# PR #118 · Integration und Abnahme

Stand 02.12.2026. Die Integration `dde9ad7` enthält `develop` bis `f91bab8` einschließlich #120. Der geprüfte Code einschließlich der Webkorrekturen liegt in `0e87266`.

## Entscheidungen

- Die Gastansicht zeigt den öffentlichen Katalog mit Sonderstempel-, Themen- und regulärem Filter. Besuchsbezogene Filter und persönlicher Fortschritt setzen ein Konto voraus.
- Der persönliche Fortschritt zählt reguläre Stempelstellen. Die Zähleranimation startet mit der beim App-Start bekannten Einstellung für reduzierte Bewegung und reagiert weiter auf Änderungen der Systemeinstellung.
- Automatische Tourenplanung und klassischer Editor aus `develop` behalten ihren Einstieg. Die schwebenden Aktionen liegen innerhalb derselben begrenzten Inhaltsbreite wie die Tourenliste. Auch bei einer leeren Liste ist die automatische Planung erreichbar. Die Webkarte begrenzt den Zoom auch bei mehreren Punkten an derselben Koordinate. Escape schließt das Vollbild und setzt den Fokus auf den Vollbildbutton zurück.
- Supabase für SSO, rechtliche Links, Stammdatenfilter, Kontotrennung und die CAP-Optimierungen bleiben aus `develop` erhalten. CAP löst die von Expo exportierten HTML-Routen weiterhin vor dem statischen Fallback auf.
- Die fünf Tabs haben explizite zugängliche Namen. Die Vorprüfung zu Schrift, Gruppenauswahl und Detailaktionen ist als [historischer iOS-Nachweis](pr118-accessibility-fix.md) verlinkt.

## Geprüft

| Prüfung | Ergebnis |
| --- | --- |
| App, CAP und Release-Automation | 499 App-Tests in 99 Suites, 131 CAP-Tests, 48 Release- und 2 OTA/Fingerprint-Tests bestanden. Der lokale Jest-Lauf unter Node 26 wurde nach dem Ergebnis mit `--forceExit` beendet. |
| Quellcode und Build | TypeScript, gezieltes ESLint für die Integrationsdateien, Expo-Webexport, iOS-JavaScript-Bündelung und Whitespace-Prüfung des Integrationscommits bestanden. |
| Gastansicht und Suche | T3-Browser mit aktuellem Basic-Export gegen isoliertes CAP/SQLite. Viewports 320 × 568, 390 × 844 und 1440 × 900. Dokumentbreite entsprach jeweils der Fensterbreite. Suche eingeben und leeren geprüft. Die Tab-Namen waren Stempel, Karte, Touren, Freunde und Profil. |
| Anmeldung und Wandergruppe | Echte lokale Basic-Anmeldung als Testkonto. Leertaste wechselte die Freundes-Checkbox von `false` auf `true`. Schließen verwarf die Auswahl, Fertig übernahm sie. |
| Freundesuche | Der gemeinsame Dialog öffnete. Die Suche nach der synthetischen Testfreundin erreichte CAP. Leeren setzte das Suchfeld zurück, Schließen entfernte den Dialog. |
| Kartenfilter | Der Parkplatzschalter wechselte per Leertaste von aktiv auf inaktiv. |
| Touren auf Desktop | Automatische Planung öffnete den Zeitschritt. Die Sortierung lag oberhalb der schwebenden Aktionen. Der klassische Editor öffnete bei gleichen Koordinaten mehrerer Stempelstellen. Das Suchfeld blieb beim Vollbildwechsel montiert. Tab und Umschalt+Tab blieben im Dialog. Escape schloss ihn und stellte den Fokus auf dem Vollbildbutton wieder her. |
| Stempeldetail und Abzeichen | Teststempel 8 im mobilen Detail über „Besuch stempeln“ gespeichert. CAP bestätigte den Besuch. Das Detail zeigte „Erneut stempeln“, die Erfolgskarte zeigte Bronze und 7 → 8 reguläre Stempel. |

## Screenshots am Integrationsstand

- [Gastansicht auf Desktop](evidence/pr118-current/guest-1440.png)
- [Gastansicht bei 390 Pixeln](evidence/pr118-current/guest-390.png)
- [Wandergruppe nach Eingabe per Leertaste](evidence/pr118-current/group-390.png)
- [Gemeinsame Freundesuche bei 390 Pixeln](evidence/pr118-current/friend-search-390.png)
- [Kartenfilter auf Desktop](evidence/pr118-current/map-filters-1440.png)
- [Tourenliste mit erreichbarer Sortierung](evidence/pr118-current/tours-1440.png)
- [Tourkarte im Vollbild](evidence/pr118-current/tour-fullscreen-1440.png)
- [Stempeldetail bei 390 Pixeln](evidence/pr118-current/stamp-detail-390.png)
- [Serverbestätigter Bronze-Erfolg bei 390 Pixeln](evidence/pr118-current/bronze-390.png)

## Native Abnahme

Der vorgegebene Simulator iPhone 18 Pro mit iOS 27.2 war beim Öffnen durch die T3-Sitzung von #120 belegt. `agent-device` meldete `DEVICE_IN_USE` und nahm keine Eingabe an. Für #118 ist ein signiertes Simulatorpaket mit integriertem JavaScript-Bundle und lokalem Basic-Backend vorbereitet. Die nativen Module stammen aus dem vorhandenen #120-Simulatorpaket.

Vor Freigabe den integrierten Stand bei `accessibility-extra-extra-extra-large` prüfen. In der Stempelliste und im Detail müssen Titel, Status und Aktionen erreichbar sein. Beschreibung und Aktionen separat scrollen, Gruppe wählen und verwerfen, Freunde-Filter wechseln und Profilbearbeitung öffnen. Vor und nach der Schriftumstellung die Einstellung dokumentieren und die Prüfansichten aufnehmen. Die historischen Screenshots zeigen `accessibility-extra-large`, zwei Stufen darunter.

Für die VoiceOver-Abnahme Fokusreihenfolge, gesprochene Namen und Auswahlzustände sowie Wisch- und Aktivierungsgesten mit laufendem VoiceOver prüfen. Ein Accessibility-Baum belegt die sichtbaren Rollen, Namen und Zustände der Schnittstelle. Sprachausgabe und Gesten erfordern einen eigenen Durchgang. Für eine belastbare Abnahme kann ein physisches iPhone verwendet werden. [Apple-Anleitung zur Accessibility-Prüfung](https://developer.apple.com/documentation/accessibility/performing-accessibility-testing-for-your-app)

PR bleibt bis zur dokumentierten nativen Abnahme im Entwurf. Danach die GitHub-Prüfungen des veröffentlichten Heads prüfen und per Squash nach `develop` mergen.
