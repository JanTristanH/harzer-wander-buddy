# Was Wanderer im Harz beim digitalen Stempeln vermissen

**Empfehlung für das erste iPhone-Bild**

**Spontan stempeln. Ohne Challenge.**

Zeig eine ausgewählte Stempelstelle mit „Besuch registrieren“ direkt auf der Karte. Das greift die häufigste konkrete Hürde auf. Sieben der acht Berichte zum Stempeln stammen allerdings aus der Harz-App von 2022. Für einen zweiten Einstieg eignet sich die Tourenplanung. Der Wunsch, eine Route aus Stempelstellen zu erstellen, taucht auch 2026 auf.

## Die fünf häufigsten Beschwerden

35 von 112 schriftlichen Rezensionen haben einen oder zwei Sterne. Die Zahlen in den App-Spalten zählen Rezensionen je Thema. Eine Rezension kann mehrere Themen enthalten.

| Beschwerde | Harz | Community | KartoGuide | Harz App mit Stempelheft | Anteil an 35 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stempeln ist versteckt, umständlich oder scheitert vor Ort | 7 | 0 | 1 | 0 | 8 (23 %) |
| Hoher Preis, Abo oder zusätzliche Bezahlschranke | 0 | 2 | 5 | 0 | 7 (20 %) |
| Frühere Stempel fehlen nach dem Wechsel oder lassen sich nicht nachtragen | 4 | 3 | 0 | 0 | 7 (20 %) |
| Route mit Stempelstellen planen oder dorthin navigieren ist schwierig | 1 | 2 | 3 | 0 | 6 (17 %) |
| Unklar, welche Stempel noch fehlen und was schon erreicht ist | 3 | 2 | 0 | 0 | 5 (14 %) |

16 der 35 kritischen Texte stammen aus 2022. Unter den sieben aus 2025 und 2026 nennen drei den Preis und zwei fehlende Stempelstellen. Vor Veröffentlichung deshalb auch die Kartenabdeckung prüfen. Aus den Berichten lässt sich keine aktuelle Fehlerquote ableiten.

## Texte und Motive für den App Store

Die Zitate sind kurze Originalausschnitte. Die fett gesetzten Zeilen sind Entwürfe für die Screenshots. Geprüft am [Quellstand 2e7e8a39](https://github.com/JanTristanH/harzer-wander-buddy/tree/2e7e8a3929f74240dd1fb22c74f94bb13450225c) für angemeldete Nutzer, ohne iPhone-Praxistest.

| Wortlaut und Review-ID | Headline | Was im Bild zu sehen sein sollte |
| --- | --- | --- |
| „Warum muss ich erst eine Challenge anlegen?“ · 8493467782 | **Spontan stempeln. Ohne Challenge.** | [Karte](../../app/app/%28tabs%29/map.tsx) mit geöffneter Stempelstelle und [direkter Aktion](../../app/lib/map-stamp-action.ts). Belegt den Einstieg ohne Vorbereitung. Keine Garantie für jeden Check-in. |
| „Ohne Abo geht gar nichts“ · 9218168842 | **Stempel sammeln mit kostenlosem Konto** | Stempelpass mit erstem Besuch. Die [Kontoinfo](../../app/components/suggestion-results.tsx) nennt das Sammeln ausdrücklich. Vor Freigabe mit dem aktuellen Preismodell abgleichen. |
| „Stempelstellen nachträglich stempeln“ · 8584759413 | **Stempel vergessen? Einfach nachtragen.** | [Mehrfachauswahl](../../app/app/%28tabs%29/index.tsx) mit „Stempeln“, danach [Besuchsdatum ändern](../../app/app/%28tabs%29/__tests__/index-multi-select.test.tsx). Datum online bei einem Besuch je Stelle änderbar. Keine Zusage zu Fremdimport oder Backup-Wiederherstellung. |
| „Routen anhand von Stempelstellen erstellen“ · 13778076120 | **Stempelstellen auswählen. Route planen.** | [Neue Tour planen](../../app/app/%28tabs%29/tours.tsx) mit zwei [nummerierten Stopps](../../app/components/tour-planner-ui.tsx). Die Aussage beschränkt sich auf Planung und verspricht keine Sprachführung. |
| „Was habe ich geschafft, was ist offen“ · 8584759413 | **Schon gestempelt oder noch offen?** | [„Dein Fortschritt“](../../app/app/%28tabs%29/index.tsx) mit Zähler und Filter „Unbesucht“. Zeigt den Sammelstand, ohne Vollständigkeit aller Sonderhefte zu versprechen. |

## Stichprobe vom 27. Dezember 2026

| Apple App Store | Texte | 1 Stern | 2 Sterne |
| --- | ---: | ---: | ---: |
| [Harz](https://apps.apple.com/de/app/id573529806) | 46 | 15 | 8 |
| [Harzer Wandernadel Community](https://apps.apple.com/de/app/id1620616675) | 44 | 1 | 5 |
| [KartoGuide Harz](https://apps.apple.com/de/app/id1609939897) | 13 | 4 | 2 |
| [Harz App mit Stempelheft](https://apps.apple.com/de/app/id1635542796) | 9 | 0 | 0 |
| Gesamt | 112 | 20 | 15 |

[CSV mit Apple-IDs, Datum, Sternen und Zuordnung](ios-rezensionen.csv). Für die vier Harz-Apps wurden alle erreichbaren Texte übernommen. Apples [Rezensionsfeed](https://itunes.apple.com/de/rss/customerreviews/page=1/id=573529806/sortby=mostrecent/json) wurde je App und Store bis zur ersten leeren Seite oder Seite 10 abgefragt. Sortierung nach Aktualität, in DE zusätzlich nach Nützlichkeit. DE lieferte 110 Texte, NL zwei. AT, CH, GB, US, DK, BE, PL, CZ, FR und LU lieferten keine weiteren. Zusammengeführt nach Review-ID. Reine Sternebewertungen und Entwicklerantworten zählen nicht. Apple begrenzt die öffentliche Auswahl.

Als Gegenprobe zum [Oktober-Audit](app-store-review-audit.md) wurden 2.490 Texte zu [komoot](https://apps.apple.com/de/app/id447374873) und 1.249 zu [Outdooractive](https://apps.apple.com/de/app/id1364846172) aus DE, AT, CH und NL separat durchsucht. Treffer für Harz, Brocken, regionale Ortsnamen, Wandernadel, HWN und Stempel wurden geprüft. Der einzige Treffer mit höchstens zwei Sternen betraf Radtouren am Brocken. Die beiden überregionalen Apps fließen daher nicht in die Harz-Stichprobe ein. Die Stichwortsuche kann indirekte Bezüge übersehen.

Alle 35 kritischen Texte wurden vollständig gelesen und je konkreter Beschwerde einmal gezählt. Auch nachträglich behobene Probleme zählen als historische Erfahrung. 21 Texte nennen mindestens eines der fünf Themen. Die übrigen 14 stehen unter „Weitere“, etwa fehlende Ortsdaten, Sperrungen, Registrierung oder pauschale Kritik. Die Kurznotizen dokumentieren die Zuordnung ohne Nutzernamen.
