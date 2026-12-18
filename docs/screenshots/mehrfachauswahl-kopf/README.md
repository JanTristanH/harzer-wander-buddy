# Fixierter Kopfbereich der Stempelstellenliste

Die Vorher-Bilder und die normale Liste wurden am 17.12.2026 in der lokalen Web-App (390 × 800, angemeldet mit dem Testkonto gegen das lokale Backend) aufgenommen. Anlass ist ein Befund aus dem Android-APK-Test: [Bild](../../todos/apk-test-2026-12-17/bilder/17_0853_auswaehlen.jpeg).

Die vier neuen Auswahlbilder vom 18.12.2026 zeigen die isolierte Webansicht in Chromium mit synthetischen Testdaten und simuliertem Anmeldestatus, ohne Tab-Leiste. Alle sind 510 px gescrollt.

## Vorher

| Auswahl, 150 px gescrollt | Auswahl, 750 px gescrollt | Liste, 300 px gescrollt |
| --- | --- | --- |
| ![Auswahlleiste halb abgeschnitten](vorher-auswahl-150px.png) | ![Kopie überdeckt Suche und Filter](vorher-auswahl-750px.png) | ![„Auswählen“ ist weggescrollt](vorher-liste-300px.png) |

Titelzeile und Auswahlleiste scrollten mit der Liste. Die Leiste war deshalb zeitweise abgeschnitten („N ausgewählt“ und „Abbrechen“ fehlten). Erst kurz vor dem vollständigen Verschwinden erschien eine fixierte Kopie, die dann Suche und Filter überdeckte. „Auswählen“ war nach dem Scrollen nicht mehr erreichbar.

## Nachher

| Liste, 300 px gescrollt | Auswahl, gescrollt | Auswahl, iPhone SE (375 × 667) |
| --- | --- | --- |
| ![„Auswählen“ bleibt sichtbar](nachher-liste-300px.png) | ![Auswahlleiste über der gescrollten Liste](nachher-auswahl-gescrollt.png) | ![Kleines Display](nachher-auswahl-iphone-se.png) |

Titelzeile mit „Auswählen“ und im Auswahlmodus die Auswahlleiste stehen jetzt fest über der Liste. In der normalen Liste bleiben Suche und Filter am oberen Listenrand. Bei der Mehrfachauswahl scrollen sie mit den Einträgen weg. „Stempeln“ ist weiterhin der einzige Primärbutton. Native iOS- und Android-Ansichten wurden hier nicht aufgenommen.

| Offline, 360 × 640 | Nach simuliertem Speicherfehler, 360 × 640 |
| --- | --- |
| ![Feste Aktionen mit Offline-Hinweis](nachher-auswahl-offline.png) | ![Fehlermeldung unter den Aktionen](nachher-auswahl-toast.png) |

Für diese beiden Aufnahmen wurden die Offline-Speicherung simuliert und die Textgröße per CSS auf 120 % der Elternschrift gesetzt. Der Auswahlkopf ist rund 219 px hoch. Der Toast beginnt 10 px darunter und lässt beide Aktionen sichtbar.
