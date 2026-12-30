# Harzer Wander Buddy · App Store · de-DE

**Name**
Harzer Wander Buddy

**Untertitel**
Stempel sammeln, Touren planen

**Werbetext**
Zwei Stunden Zeit und Lust auf den Harz? Finde eine Runde mit Stempelstellen, die dir oder deinen Freunden noch fehlen.

**Beschreibung**

Du hast den Stempel vom Brocken schon, aber deiner Freundin fehlt er noch. Dann geht’s eben zusammen noch mal rauf.

Mit Harzer Wander Buddy siehst du auf der Karte, wer aus deiner Wandergruppe wo schon war. Wähle dafür die Freunde aus, die diesmal mitkommen. Wenn ihr nur einen Nachmittag Zeit habt, gib euren Startpunkt und die Zeit fürs Wandern an. Die App schlägt euch passende Runden vor.

Die Karte und die Liste zeigen alle 222 regulären Stempelstellen der Harzer Wandernadel. Für jeden Ort kannst du deine Besuche nachschlagen und dir eine Notiz machen. Zum Beispiel, wo der schönste Platz für eine Pause war.

Im Abzeichenalbum siehst du, welche Abzeichen du schon hast und wie viele Stempel dir zum nächsten fehlen.

Harzer Wander Buddy ist ein unabhängiger Begleiter für deine Wanderungen. Die App ersetzt dein offizielles Stempelheft nicht.

**Schlüsselwörter**
wandern,harz,wandernadel,stempelstellen,wanderkarte,ausflug,abzeichen,stempelheft,rundweg,brocken

Die übrigen Felder (Kategorie, URLs, App-Datenschutz, Altersfreigabe, Prüfhinweise) stehen in [app-store-connect.md](app-store-connect.md).

## Bildfolge für iPhone

Die fünf RGB-PNGs in [de-DE](de-DE/) in nummerierter Reihenfolge verwenden (1320 × 2868 px). Vor dem Upload jede Demoansicht im einzureichenden iOS-Build prüfen und abweichende Aufnahmen ersetzen.

Die [Anleitung zum Aktualisieren](aktualisieren.md) erklärt den Build und die Aufnahmen. Für Text- oder Buddy-Wechsel genügen [Layout](layout.json) und [Generator](render.py).

Alle Motive aufgenommen am 29. Dezember 2026 mit App 2.13.0, App-Stand `b6f610ca` (Tag `app-v2.13.0`). Motiv 01 braucht zusätzlich das lokale Backend ab `f187e886`, das die Tourvorschläge ohne unnötige Umwege berechnet. Gerät: iPhone 18 Pro im Simulator mit iOS 27.2, heller Modus, normale Schriftgröße, Deutsch. Die [Originale](ios/) sind 1206 × 2622 Pixel groß. Die Statusleiste wurde bei der Aufnahme vereinheitlicht. Das lokale Basic-Profil verwendet fiktive Besuche und eine Demo-Freundschaft.

| Motiv | Aufnahme im Simulator | Buddy |
| --- | --- | --- |
| [01](de-DE/01.png) · Stempelrunde | Nach 04 und 03 „Touren finden“ antippen. „Tour & Stationen“ aufklappen, zum zweiten Vorschlag „Harzabenteuer · Regenstein-Mühle – Burgruine Regenstein“ blättern und die [Details](ios/01-details.png) aufnehmen. Wieder zuklappen, „Ganze Route anzeigen“ antippen und die Karte nach unten schieben, bis über der Runde Platz für den Titel ist und das Restaurant-Symbol verschwindet. Dann die [Karte](ios/01.png) aufnehmen. | welcome.png |
| [02](de-DE/02.png) · Besuche | Stempel → Eckertalsperre – Staumauer → [Meine Besuche](ios/02.png). Auf das Foto warten. | stamp-success-badge.png |
| [03](de-DE/03.png) · Gruppenplanung | Vor der Planung unter Stempel → Gruppe Tom auswählen und mit „Fertig“ übernehmen. Nach 04 „Weiter“ antippen, „Optionen“ unverändert mit „Weiter“ bestätigen. [Mit Gruppe](ios/03.png) ist dann vorausgewählt. | telescope.png |
| [04](de-DE/04.png) · Zeitbudget | Touren → Tour automatisch planen. Unter „Start“ nach „77“ suchen und „Parkplatz für 76, 77, 78 Rundweg“ auswählen, der Schritt „Zeit“ öffnet sich danach von selbst. Dort [2 Std.](ios/04.png) wählen. | map-poster.png |
| [05](de-DE/05.png) · Abzeichen | Profil → [Alle Abzeichen entdecken](ios/05.png). | coffee.png |

## Bildfolge für iPad

Für das 13-Zoll-iPad gibt es dieselben fünf Motive mit denselben Texten: [de-DE/ipad](de-DE/ipad/) in nummerierter Reihenfolge (2064 × 2752 px). App Store Connect bietet das iPad-Feld erst an, wenn der ausgewählte Build iPads unterstützt.

Aufgenommen am 30. Dezember 2026 aus dem Stand mit iPad-Unterstützung (nach App 2.13.0) auf dem iPad Pro 13" (M5) im Simulator mit iPadOS 27.2, hochkant, heller Modus, normale Schriftgröße, Deutsch. Unter „Einstellungen → Multitasking & Gesten“ war „Apps im Vollbildmodus“ gewählt, sonst zeigt die Statusleiste den Namen der Demo-App. Die [Originale](ipad/) entstehen wie in der Tabelle oben mit `--pixel-density 2`. Bei Motiv 01 „Ganze Route anzeigen“ antippen und die Karte nach unten schieben, bis die Geschäfte unten links unter dem Buddy liegen. Ausschnitte und Winkel stehen in [layout.json](layout.json) unter `ipad`.

## Gestaltung

Gestaltung nach [Adrian Partains Reel](https://www.instagram.com/reel/DhElteMpIJe/). Die Hügel laufen über alle fünf Bilder weiter. Die hervorgehobenen Karten sind vergrößerte Ausschnitte der App. Die [Buddy-Illustrationen](../../app/assets/images/buddy/) stammen aus dem Projekt. Kein Videomaterial aus dem Reel ist enthalten.

## Google Play

- [Smartphone](google-play/Smartphone/) enthält die fünf Motive in der Reihenfolge 01 bis 05 als RGB-PNGs mit 1080 × 1920 Pixeln (9:16).
- [Vorstellungsgrafik](google-play/Vorstellungsgrafik/Harzer-Wander-Buddy.png) ist das separate Querformat mit 1024 × 500 Pixeln.

Die Smartphone-Motive stammen noch aus den iOS-Aufnahmen vom 19. Dezember 2026 mit App 2.3.0. Das Layout ist für Google Play angepasst. Der Generator für die iPhone-Bilder lässt diese Exporte unverändert.
