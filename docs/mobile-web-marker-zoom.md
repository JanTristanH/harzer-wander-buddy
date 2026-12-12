# Zoom mit 222 Stempeln im Web

Der bisherige Canvas skaliert während der Geste mitsamt den Pins. Erst nach
dem Zoom zeichnet er sie wieder in Originalgröße. Der neue Renderer behält
diesen Puffer für Schwenks und verwendet während des Zooms eine zweite,
auf den Bildschirm begrenzte Zeichenfläche. Er projiziert die Koordinaten
einmal zu Gestenbeginn und zeichnet pro Schritt nur die Pins, die den
Ausschnitt schneiden. Alle 222 Einträge bleiben erhalten. Überlappungen in
der Übersicht bleiben möglich.

Die Pins teilen sich Bildflächen von bis zu 1024 × 1024 Pixeln. Dadurch
wechselt die Zeichenroutine seltener die Bildquelle. Während des Einrastens
folgt sie der tatsächlichen CSS-Transformation von Leaflet. Die transparenten
Trefferflächen werden bei Pinch-Bewegungen erst am Ende neu positioniert.
Bildmarker und Warnhinweise verwenden weiter Leaflets eigene Darstellung.

## Messung am 12.12.2026

Chrome 158.0.8127.108 auf dem Mac, 390 × 844 CSS-Pixel, DPR 3, sechsfach
gedrosselte CPU. Der Test lädt Leaflet und den jeweiligen TypeScript-Renderer
mit 222 Koordinaten aus dem Stempelkatalog von 2022. Er simuliert die
Leaflet-Bewegungen eines Pinch-Zooms zwischen Stufe 8 und 10 mit wanderndem
Mittelpunkt. Drei Durchläufe in wechselnder Reihenfolge, je vier Gesten mit
45 Schritten, die erste zum Aufwärmen. Zeiten in ms pro Schritt.

| Variante | Median je Lauf | p95 je Lauf | Größter Bildabstand |
|---|---|---|---|
| Bisherige Skalierung (351a779) | 0,1 / 0,2 / 0,1 | 0,8 / 1,4 / 1,0 | 16,8 |
| Vollständiges Neuzeichnen des bisherigen Puffers | 1,4 / 1,6 / 1,3 | 2,1 / 2,8 / 2,4 | 16,8 |
| Live-Zoom mit gemeinsamen Pin-Grafiken | 0,1 / 0,6 / 0,1 | 1,0 / 1,2 / 1,0 | 16,8 |

Die Schrittzeit misst den synchronen Aufruf von Leaflets Bewegungsroutine
einschließlich der Ereignisbehandlung. Sie enthält weder Start und Ende der
Geste noch spätere GPU-Arbeit. Der Bildabstand basiert auf requestAnimationFrame.
Im zweiten Durchlauf liefen zeitweise lokale Codeprüfungen. Der Vergleich
mit vollständigem Neuzeichnen ist eine synthetische Variante des alten
Renderers. Die Bildrate war bei allen drei Varianten gleich. Der Vorteil
gegenüber dem bisherigen Stand liegt in der konstanten Pin-Größe während
der Geste. Der Test enthält weder Hintergrundkacheln noch React oder echte
Touch-Eingaben. Ein Test auf einem schwächeren Handy steht aus.

## Wiederholen

Im Repository-Stamm mit installierten App-Abhängigkeiten, auflösbarem
playwright-core und lokalem Chrome ausführen.

```sh
node scripts/measure-web-marker-zoom.cjs 351a779
```

Der Test prüft die Endpositionen aller Trefferflächen, die Größe und Position
eines Pins bei gebrochenem Zoom, die Zeichnung beim animierten Einrasten und
das Aufräumen nach unmittelbar aufeinanderfolgenden Zoomvorgängen. Er nutzt
interne Methoden der installierten Leaflet-Version für reproduzierbare Schritte.
