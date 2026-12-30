# Kreativ-Inhalte für den App Store

Bilder für die Kopfzeile der Produktseite und für die Suchergebnisse ab iOS 27 und iPadOS 27. Die Zuschnitte zeigt die [Übersicht](uebersicht.png), einzeln liegen sie unter [vorschau](vorschau/).

| Platzierung | Datei | Inhalt |
| --- | --- | --- |
| Kopfzeile, 3840 × 1646 | [kopfzeile-a-panorama.png](kopfzeile-a-panorama.png) | Buddy vor Harz-Hügeln, ohne Text |
| Suchergebnis, 3840 × 2560 | [suchergebnis-a-karte.png](suchergebnis-a-karte.png) | Karte mit Stempelstellen, „Finde Stempelstellen im Harz.“ |

In App Store Connect gehören nur diese zwei Dateien, nicht die Vorschauen. Landschaft und Karte sind frei gezeichnet. Die Nummern gibt es wirklich, ihre Lage im Bild ist erfunden.

## Marker

Die Marker sind die Stempel-Marker der App. [render.py](render.py) liest Form, Farben, Rand, Schatten und Nummernfeld aus [map-marker-style.json](../../../app/lib/map-marker-style.json) und [marker.svg](../../../app/assets/images/map/marker.svg) und zeichnet sie in Zielgröße. Ändert sich der Marker in der App, die Bilder neu erzeugen.

- Grün `#2e6b4b` (`visited-stamp`): besucht
- Braun `#aa806b` (`open-stamp`): noch nicht besucht

## Vorgaben von Apple

Stand 29. Dezember 2026.

| | Kopfzeile | Suchergebnis |
| --- | --- | --- |
| Seitenverhältnis | 21:9 | 3:2 |
| Maße in Pixeln | 3840 × 1646 | 1920 × 1280 bis 3840 × 2560 |
| Sicherer Bereich | 1646 × 661 ab (1097, 493) | 2168 × 1030 ab (836, 765), bezogen auf 3840 × 2560 |
| Bildformat | PNG | PNG oder JPEG |
| Transparenz | nicht erlaubt | nicht erlaubt |

Quellen: [Spezifikation](https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications), [Leitfaden](https://developer.apple.com/app-store/asset-best-practices/), [Verwaltung](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-your-app-store-assets).

Farbraum und maximale Dateigröße nennt Apple für diese beiden Platzierungen nicht. Die Dateien sind sRGB mit eingebettetem Profil. Apples Vorlagen verwenden Display P3.

Zuschnitte veröffentlicht Apple nicht als Zahlen. Die Vorschau verwendet Werte, die in Apples Beispielbildern gemessen wurden: iPhone hoch 1,53:1, iPhone Duo innen quer 2,72:1, iPhone Duo außen 2,34:1. Das iPad ist eine Annahme. Verbindlich ist nur „Vorschau“ in App Store Connect.

## Erzeugen

Auf macOS mit Python 3.13, im Projektordner:

```bash
python3.13 -m venv /tmp/hwb-listing
/tmp/hwb-listing/bin/python -m pip install Pillow==13.0.0
/tmp/hwb-listing/bin/python docs/app-store/kreativinhalte/render.py
/tmp/hwb-listing/bin/python docs/app-store/kreativinhalte/vorschau.py
```

[render.py](render.py) schreibt die zwei Bilder und bricht ab, wenn Buddy, Text oder die Marker der Kopfzeile den sicheren Bereich verlassen. Buddy stammt aus [app/assets/images/buddy](../../../app/assets/images/buddy/) und wird ohne seinen kleinen Hintergrund eingesetzt. [vorschau.py](vorschau.py) baut daraus Zuschnitte und Übersicht.
