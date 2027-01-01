# Harzer Wander Buddy · Designsprache

Diese Datei beschreibt die mit dem geführten Onboarding eingeführte Designsprache. Sie dient als Referenz, um weitere Ansichten der App schrittweise daran auszurichten. Die Werte stammen aus `app/app/onboarding.tsx`. Nebenseiten beziehen sie aus `BuddyColors` in `app/constants/theme.ts` und nutzen `PageShell`, `PageCard` und `PageButton` aus `app/components/page-shell.tsx` (runder Zurück-Pfeil, Serifentitel, warmer Hintergrund). Das Onboarding selbst definiert seine Werte weiterhin lokal; das bestehende `Colors`-Objekt entspricht dieser Palette nicht.

## 1. Charakter und Leitlinien

Die App wirkt wie ein freundlicher Begleiter für draußen: warm, ruhig, naturverbunden und leicht verständlich. Cremefarbene Flächen, Waldgrün, weiche Rundungen und illustrative Waldtiere tragen diesen Charakter. Große Serifentitel geben den Einstiegsansichten Persönlichkeit; klare Systemschrift hält Formulare und Navigation gut lesbar.

- Eine Ansicht hat einen klaren Zweck und eine erkennbare Hauptaktion.
- Informationen erscheinen dort, wo sie für die nächste Entscheidung gebraucht werden.
- Große Abstände und wenige Elemente geben wichtigen Inhalten Raum.
- Optionale Aktionen sind ausdrücklich freiwillig und visuell nachgeordnet.
- Dekoration unterstützt Orientierung und Stimmung. Listen, Karten und Detaildaten erhalten den Platz, den ihre Aufgabe benötigt.
- Auswahl, Ladezustand und Fehler sind verständlich erkennbar. Farbe allein reicht als Rückmeldung nicht aus.

## 2. Farben

### Hintergründe und Oberflächen

| Rolle | Aktueller Wert | Verwendung |
| --- | --- | --- |
| Seitenhintergrund | `#F7F5EF` → `#F3EFE6` → `#F0EBE1` | Standardhintergrund aller Ansichten in App und Web: sehr sanfter vertikaler Verlauf mit feiner Papierkörnung (`BuddyBackground` bzw. `BuddyBackdrop` als erstes Kind der Wurzelansicht), keine kräftigen Farbwechsel |
| Aktionsbereich unten | `#F3EFE6` | Ruhige Fläche hinter der Hauptaktion |
| Inhaltskarte | `#FFFFFFCC` | Weiß mit 80 % Deckkraft über dem warmen Hintergrund |
| Leichte Kachel | `#FFFFFF99` | Weiß mit 60 % Deckkraft für Vorteile und Avatar-Auswahl |
| Hervorgehobene Auswahl | `#E7EDDE` | Heller Salbeiton, zusammen mit grünem Rand und Häkchen |
| Eingabefeld | `#F4F6ED` | Leicht grün getönte Fläche innerhalb einer Karte |
| Sekundärbutton | `#E8DFCF` | Warmer Sandton für zusätzliche Aktionen |
| Dialogfläche | `#FFFFFF`, dunkel `#2A322B` mit Rand `#4F5C52` | `dialogSurface()`; im dunklen Design heller als die Karten der Seite |
| Dialoghintergrund | `rgba(30,42,30,0.42)`, dunkel `rgba(0,0,0,0.55)` | `DialogBackdrop`; über einem leichten Blur, siehe Abschnitt 6 |
| Illustrationsfläche | `#DFE7D4` | Salbeigrün hinter großen Funktions-Icons |
| Kleiner Illustrationsakzent | `#F6DFC4` | Dezentes Apricot, sparsam einsetzen |

### Text, Aktionen und Konturen

| Rolle | Aktueller Wert | Verwendung |
| --- | --- | --- |
| Große Titel / Eingabetext | `#21382B` | Dunkles Waldgrün |
| Icons / Navigation / aktive Labels | `#315B43` | Wiederkehrendes funktionales Grün |
| Primärbutton | `#397B52` | Einzige aktive Hauptaktion der Ansicht |
| Text auf Primärbutton | `#F5F3EE` | Warmes, fast weißes Creme |
| Text auf Sekundärbutton | `#374337` | Dunkler Text auf Sand |
| Fließtext | `#65715E` | Gedämpftes Grün für Erklärungen |
| Hilfstext | `#526351`, dunkel `#A9B7A6` | `app.textMuted`: Hinweise, Datumsangaben und Platzhalter, auch auf Sand mit 4,5:1 lesbar |
| Eyebrow | `#5D6755` | Kleine kontextgebende Überschrift |
| Aktiver Fortschritt / Auswahlrand | `#41664A` | Fortschrittssegmente, Auswahlrand, Häkchenfläche |
| Inaktiver Fortschritt | `#DCE1D4` | Sichtbar, aber deutlich zurückhaltend |
| Neutraler Auswahlrand | `#E1E4D8` | Ungewählte Kacheln |
| Eingaberand | `#72856A`, dunkel `#76897A` | Abgrenzung des Eingabefelds, mindestens 3:1 zur Fläche (WCAG 1.4.11) |
| Fehler | `#8A2D1F` | Dunkles Rostrot plus konkrete Fehlermeldung |

Für neue Ansichten diese Rollen wiederverwenden, statt jeweils ähnliche neue Grüntöne einzuführen. Bei einer späteren Zentralisierung eignen sich Namen wie `background`, `surface`, `textStrong`, `textMuted`, `primary`, `secondary`, `selectedSurface`, `border` und `error`. Diese Namen sind eine Empfehlung und derzeit keine vorhandenen Exporte.

## 3. Typografie

Schriftfamilien über `Fonts` aus `app/constants/theme.ts` verwenden. `Fonts.serif` nutzt auf iOS `ui-serif`, im Web Georgia / Times New Roman und auf anderen Plattformen die verfügbare Serifenschrift. Funktionale Texte verwenden die Systemschrift; für explizite plattformübergreifende Vorgaben steht `Fonts.sans` bereit. Es wird keine zusätzliche Schriftdatei benötigt.

| Element | Größe / Zeilenhöhe | Gewicht / Ausrichtung |
| --- | --- | --- |
| Einstiegstitel | 32 / 39 | Serif, zentriert im Onboarding |
| Titel eines Tabs | 24 / 30 | Serif, `tabTitle()` aus `app/constants/text-styles.ts` |
| Kompakter Titel | 28 / 34 | Serif, z. B. über der Avatar-Auswahl |
| Erklärung | 15 / 23 | Systemschrift, zentriert in Einstiegsansichten |
| Kartentitel | 16 / 20 | 700, linksbündig |
| Schrittnavigation | 14 | 600 |
| Buttonlabel | 13 / 18 | 500, zentriert |
| Eingabelabel | 13 | 600 |
| Eingabewert | 20 | Systemschrift |
| Hinweis | 13 / 20 | Regulär |
| Kleiner Hilfstext | 12 / 18 | Regulär |
| Filterchip | 14 / 18 | 600, `filterChipLabel()` |
| Eyebrow | 11 | 700, Großbuchstaben, Buchstabenabstand 2 |

Großbuchstaben auf kurze Kontextlabels beschränken. Serifenschrift für zentrale Überschriften verwenden, Systemschrift für Zahlen, Metadaten, Bedienelemente und längere Texte. Listen und Detailinformationen bleiben linksbündig. Die Zentrierung des Onboardings ist kein Vorbild für jede Datenansicht.

## 4. Layout, Abstände und Rundungen

Alle Größen sind React-Native-Layoutwerte, also logische Einheiten; im Web entsprechen sie CSS-Pixeln.

- Onboarding-Inhalt: maximal 560 breit und auf großen Ansichten horizontal zentriert.
- Auf dem iPad bleiben Listen, Formulare und feste Aktionsleisten in einer zentrierten Spalte von höchstens 720 (`Layout.contentWidth`). Karten füllen das Fenster; Kopfzeile, Suche und Sheet der Touren sowie Bedienelemente und Auswahl des Karten-Tabs behalten die Spalte. Im Karten-Tab stehen Suche, Gruppe, Ebenen und Filter dort in einer Zeile; Standort und Zoom bleiben am rechten Rand.
- Hauptinhalt: 28 horizontaler Außenabstand, 20 oben und 24 unten.
- Vertikale Inhaltsabstände: überwiegend 16; eng zusammengehörige Elemente 4–8.
- Inhaltskarten: 20 Innenabstand, 16 Abstand zwischen ihren Elementen.
- Kachelraster: 12 Abstand; Avatar-Kacheln je 47 % breit für zwei Spalten.
- Navigation oben: 24 horizontaler Außenabstand. Zurück ist überall `BackButton` aus `app/components/page-shell.tsx`: rund, 48 × 48, Pfeil nach links, ohne Text.
- Der Pfeil führt eine Seite oder einen Schritt zurück. Was über einer Seite liegt (Dialog, Auswahl, Bild) oder einen ganzen Ablauf beendet, schließt mit einem X.
- Fortschritt: 4 hohe Segmente mit 6 Abstand; bereits erreichte Segmente sind grün.
- Aktionsbereich unten: 28 horizontal, 12 oben, 10 Abstand zum Hilfstext; unten mindestens 16 oder der größere Safe-Area-Inset.

| Komponente | Radius |
| --- | --- |
| Inhaltskarte / Auswahlkachel | 24 |
| Vorteilskachel | 20 |
| Eingabefeld | 16 |
| Karte in Listen der Tabs (`Radii.card`) | 20 |
| Standardbutton | 18 |
| Hauptbutton unten | 22 |
| Modal | 22 |
| Avatar / runder Icon-Button | Halbe Breite bzw. Höhe |

Der Onboarding-Standard ist eine ruhige Fläche ohne starken Schatten. Die Anmeldekarte verwendet noch einen weichen warmen Schatten (`#BDA981`, Y 10, Opazität 0,18, Radius 24). Neue Karten bevorzugt durch Fläche, Abstand und bei Bedarf eine feine Kontur gliedern. Schatten für tatsächliche Überlagerungen oder wenige hervorgehobene Elemente einsetzen.

## 5. Button-Hierarchie

**Pro Ansicht genau eine aktive Primäraktion.** Zwei grüne Buttons dürfen nicht um dieselbe Aufmerksamkeit konkurrieren. Der Primärbutton steht für den nächsten entscheidenden Schritt. Zusätzliche Aktionen erhalten den sandfarbenen Sekundärstil; reine Navigation bleibt eine dezente Icon-Aktion.

**Ausnahme Einwilligung:** Fragt eine Ansicht nach einer freiwilligen Einwilligung (Newsletter-Schritt), stehen „Ja“ und „Nein“ als zwei gleich große Sekundärbuttons nebeneinander, ohne Primäraktion. Eine hervorgehobene Zustimmung würde zu ihr drängen.

Im angemeldeten Onboarding liegt die Primäraktion durchgehend im unteren Aktionsbereich:

| Schritt | Primäraktion unten | Zusätzliche Aktion |
| --- | --- | --- |
| 1 · Willkommen | Beispielrunde ansehen | Beispielrunde überspringen bzw. Ohne Konto stöbern · sekundär; Auswahl des Designs im Inhalt |
| 2 · Name | Weiter | — |
| 3 · Avatar | Weiter | Eigenes Foto hochladen · sekundär |
| 4 · Standort | Ohne Standort weiter / Weiter | Standort aktivieren / erneut anfragen · sekundär |
| 5 · Wanderbuddies | Weiter | Wanderbuddies finden · sekundär |
| 6 · Newsletter | keine, siehe Ausnahme oben | Ja, zustimmen / Nein, danke · beide sekundär |
| 7 · Geschafft | Zu deinen Touren / Zur Tourenplanung / Zu den Stempelstellen | Weitere Runde planen / Tour überspringen / Runde planen · sekundär |

Vor der Anmeldung ist „Anmelden“ die aktive Primäraktion; „Los geht’s“ ist gesperrt. Nach der Anmeldung entfällt die Anmeldekarte.

**Anmeldeoptionen:** Google und Apple stehen als gleichwertige Gruppe zusammen (`ProviderButtons`): gleiche Höhe, gleicher Radius und gleiche Schriftgröße, weiß in beiden Designs. Apple nutzt immer den Systembutton. Ein „oder“ (`OrDivider`) trennt den Weg per E-Mail ab; nur er trägt den Primärbutton. Radius 16, weil das System den Apple-Knopf bei größerem Radius kleiner zeichnet. „Ich habe schon ein Konto“ ist eine Textaktion.

- Standardbutton: mindestens 52 hoch, 18 horizontaler Innenabstand, Radius 18.
- Hauptbutton unten: mindestens 58 hoch, volle Inhaltsbreite, Radius 22.
- Gedrückt: Opazität 0,88. Gesperrt: Opazität 0,48 und tatsächlich deaktivierte Interaktion.
- Während des Speicherns zeigt die Aktion „Wird gespeichert…“; Vorwärts- und Zurück-Navigation sind gesperrt.
- Labels benennen die Aktion oder ihren Ausgang: „Standort aktivieren“, „Zu den Stempelstellen“, „Ohne Standort weiter“.

Bei der Überarbeitung anderer Ansichten zuerst festlegen, welche Aktion primär ist. Sind zwei Aktionen fachlich gleichwertig, eine klare Entscheidung über die Hierarchie treffen, statt beide grün darzustellen. Gefährliche Aktionen bekommen einen passenden eigenen Stil und keine beiläufige Platzierung neben der Hauptaktion.

## 6. Komponenten und Zustände

### Eingaben

Ein sichtbares Label über dem Feld beschreibt die Eingabe. Platzhalter zeigen ein kurzes Beispiel und ersetzen das Label nicht. Ein knapper Hilfstext erklärt den erwarteten Umfang. Bei einer fehlenden Pflichtangabe bleibt die Weiter-Aktion deaktiviert. Bei Speicherfehlern bleiben Eingaben erhalten.

Zahlen aus einem festen Bereich stellt man mit `StepSlider` (`app/components/step-slider.tsx`) statt mit einem Textfeld ein. Der Wert steht immer als Text über dem Regler, und senkrechtes Wischen scrollt weiter die Seite.

### Filterchips

Die Filter über den Listen (Stempelstellen, Touren, Freunde) nutzen `filterChip()` aus `app/constants/text-styles.ts`: weiße Fläche mit feiner Linie, 48 hoch. Der aktive Chip ist grün gefüllt. Die kleineren Umrisschips unter den Touren grenzen zusätzlich ein und bleiben deshalb ruhiger.

### Leerzustände

`EmptyState` zeigt erst die Illustration, dann Titel, Text und höchstens eine Aktion, alles zentriert.

### Wander-Assistent

Antworten bestehen aus den Bausteinen in `app/components/assistant/library.tsx` und stehen ohne eigene Sprechblase auf dem Seitenhintergrund; nur die Frage liegt auf einer Salbeifläche. Vor der ersten Frage steht, dass eine KI antwortet, der Hinweis auf mögliche Fehler bleibt unter dem Eingabefeld sichtbar. Der Senden-Knopf ist die Primäraktion, Vorschläge und Links bleiben nachgeordnet.

### Auswahlkacheln

Das gesamte Element ist antippbar. Ungewählt: helle Fläche, neutraler 2-Pixel-Rand und gedämpftes Label. Gewählt: Salbeifläche, grüner Rand, kräftiges Label und ein weißes Häkchen auf einer grünen Kreisfläche. Auswahl zusätzlich über den zugänglichen Zustand mitteilen.

Raster zum schnellen Tippen (z. B. „Nummern“ im Stempelheft) haben mindestens 48 hohe Kacheln und bei großer Schrift weniger Spalten. Meldungen wie „Rückgängig“ dürfen die Kacheln weder verschieben noch verdecken.

Die Avatar-Auswahl bietet Bär, Fuchs, Luchs und „Kein Avatar“. Avatare sind 82 × 82, kreisförmig beschnitten. Die ausgewählte Vorschau ist im kompakten Screen 80 × 80; die größere Profilvorschau 142 × 142. „Kein Avatar“ ist eine reguläre Auswahl und entfernt ein vorhandenes Profilbild. Ein eigenes Foto bleibt als sekundäre Aktion verfügbar.

### Illustrationen und Icons

Feather-Icons bilden das funktionale Icon-System: meist 20–22 für Aktionen, 35–58 für größere erklärende Darstellungen. Funktionsillustrationen kombinieren einen großen runden Salbeibadge, eine feine elliptische Kontur und einen kleinen Apricotbadge. Nicht jede Karte braucht eine Illustration.

Die drei Tier-Avatare sind eigene Aquarellillustrationen: freundlicher Blick, warme Erdtöne, grünes Wandertuch und cremefarbener Hintergrund. Neue Motive sollen dieselbe ruhige Stimmung und auch in kleinen Größen erkennbare Silhouetten haben. Keine Schrift oder komplexe Landschaft innerhalb eines Avatars. Dateien und ursprünglicher Imagegen-Prompt: [Avatar-Referenz](app/assets/images/avatars/README.md).

### Overlays

Jeder Dialog nutzt `DialogBackdrop` als erstes Kind und `dialogSurface()` für seine Fläche (beide aus `app/components/ui/dialog-backdrop.tsx`), keine eigenen Hintergrundfarben. Der Rest der Seite wird abgedunkelt und liegt unter einem leichten Blur: auf iOS mit Liquid Glass, im Web per CSS. Android, ältere iOS-Versionen und „Transparenz reduzieren“ zeigen nur die Abdunklung. Menüs und Filter, deren Wirkung dahinter sichtbar bleiben soll, setzen `popover` (schwächer, ohne Blur).

Eine modale Suche liegt auf der Dialogfläche mit Radius 22. Titel, erreichbare Schließen-Aktion, Suchfeld und verständliche Leer-/Lade-/Fehlerzustände bilden die Struktur. Beim Übertragen auf andere Ansichten die Höhe und Platzierung auf kleinen Displays und mit geöffneter Tastatur prüfen; den aktuellen festen oberen Modalabstand nicht als allgemeine Layoutregel übernehmen.

## 7. Geführte Abläufe und Sprache

Das Onboarding folgt „Kontext → Nutzen → Eingabe oder Entscheidung → nächste Aktion“. Eine kurze Willkommen-Ansicht erklärt das Ziel, danach bekommt jede Komponente ihren eigenen Screen. Fortschritt und Zurück-Navigation bleiben an derselben Position. Der Inhalt scrollt; die Hauptaktion sitzt außerhalb des Scrollbereichs, damit längere Inhalte sie nicht verdrängen. Kleine Displays und größere Schrift dürfen weiterhin scrollen.

Standortberechtigungen werden erst nach einer Erklärung und einer bewussten Aktion angefragt. Eine Ablehnung verhindert den Einstieg nicht. Optionalität erscheint sowohl im Kontextlabel als auch in der möglichen Weiter-Aktion. Der Abschluss erfolgt erst, nachdem erforderliche Änderungen gespeichert wurden.

Die Sprache ist direkt, freundlich und konkret: „du“, „dein“, „Wanderbuddy“. Vorteile erklären statt technische Abläufe. Kurze Titel, danach ein bis zwei Sätze. Echte Umlaute verwenden. Keine nicht vorhandenen Funktionen oder Berechtigungen ankündigen. Fehler nennen das Problem und einen erreichbaren nächsten Schritt.

## 8. Übertragung auf den Rest der App

Für jede überarbeitete Ansicht:

1. Zweck, wichtigste Information und Primäraktion festlegen.
2. Warmen Hintergrund, passende Inhaltsflächen und bestehende Farbrollen verwenden.
3. Serifentitel und funktionale Systemschrift entsprechend der Informationshierarchie einsetzen.
4. Inhalte mit den beschriebenen Abständen und Rundungen gruppieren. Datenreiche Ansichten nach ihrer Aufgabe gestalten; die maximale Onboarding-Breite ist keine Vorgabe für Karten oder breite Tabellen.
5. Zusätzliche Aktionen sekundär gestalten und gewählte Zustände neben Farbe auch durch Text oder Icon zeigen.
6. Lade-, Leer-, Fehler-, Offline- und gesperrte Zustände mitdenken. Entwürfe bei Fehlern erhalten.
7. Auf kleinen und großen Displays, mit Tastatur, größerer Schrift und Safe Areas prüfen. Keine horizontalen Überläufe oder abgeschnittenen Bedienelemente.
8. Zugängliche Labels, Rollen, Zustände und ausreichende Kontraste prüfen. Die dokumentierten Farben ersetzen keine Kontrastprüfung der konkreten Kombination.
9. Screenshots der tatsächlichen Ansicht aufnehmen und im PR einbinden.

Langfristig können gemeinsame Farben, Abstände, Typografiestile und Buttonvarianten aus den lokal definierten Styles extrahiert werden. Diese Datei beschreibt die visuelle Richtung; eine technische Migration des gesamten Themes ist ein eigener Schritt. Die dunklen Farben beschreibt der Abschnitt „Dunkles Design“.

## Dunkles Design

Im Profil unter „Einstellungen“ gibt es die Auswahl „System“, „Hell“ und „Dunkel“, für Gäste direkt im gesperrten Profil. Vorgabe ist „System“.

Das Onboarding bietet dieselbe Auswahl im Willkommensschritt als drei Kacheln mit kleiner Vorschau an („Hell“, „Dunkel“, „Wie das Gerät“, `AppearanceTiles`). Antippen wirkt sofort. Wer nichts antippt, behält die Vorgabe oder die frühere Wahl. Ab 1,4-facher Schriftgröße stehen die Kacheln untereinander.

- Farben stehen als Rollen in `app/constants/theme.ts`, jeweils mit hellem und dunklem Wert. Komponenten lesen sie über `themedStyles((colors) => …)` für Stile und `useTheme()` für Icons und Verläufe (`app/hooks/use-theme.ts`). `AppColors` und `BuddyColors` nicht direkt verwenden: Sie bleiben immer hell.
- Ältere helle Einzelwerte haben ihre dunkle Entsprechung in `app/constants/dark-colors.ts`, getrennt nach Verwendung: `colors.ink()` für Text und Icons, `colors.fill()` für Flächen, `colors.line()` für Linien. Für Neues zuerst die Rollen in `colors.buddy` nehmen.
- Dunkle Flächen sind Waldgrün statt Schwarz, Karten etwas heller als der Hintergrund. Aktionen sind hellgrün mit dunklem Text (`primary` / `onPrimary`), damit dieselbe Farbe auch als Text und Icon auf dunklen Karten lesbar ist.
- Text auf `primary` immer mit `onPrimary` färben, nie mit festem Weiß. Jeder `Text` braucht eine Farbe, sonst ist er schwarz.
- Eingaberahmen und Auswahlkästchen brauchen in beiden Designs 3:1 zur Fläche: `buddy.inputBorderStrong`. `colors.line()` ist nur für Trennlinien und Kartenränder. Die Bahnen von `StepSlider` und `TimeDial` nutzen `buddy.track`: im hellen Design blass, damit sich der gefüllte Teil abhebt.
- Schalter über `ThemeSwitch` (`app/components/ui/theme-switch.tsx`) einbinden. Im dunklen Design sind Bahn und Knopf ein- und ausgeschaltet mit 3:1 zu unterscheiden. iOS hellt die ausgeschaltete Bahn auf, das gleicht `ThemeSwitch` aus.
- Text auf Glas über der Karte im dunklen Design mindestens in `app.textSecondary`, `app.textMuted` reicht dort nicht.
- Die Reihenfolge der Stationen steht auf `buddy.routeOrder` (`#2666B0`) mit `OnImage`.
- Auf Fotos und Verläufen gilt in beiden Designs `OnImage`. Abzeichen, Marker und Illustrationen haben feste Farben.
- Alle Karten folgen dem Design, auch kleine Kartenausschnitte. Unter „Kartenansicht“ lässt sich die Karte hell halten. `useMapScheme()` nennt die Helligkeit der Karte, nicht `useTheme()`: Route, Legende und Auswahlrand richten sich danach. Satellit, Gelände und der Web-Stil „Hell“ haben keine dunkle Fassung.
- Der Startbildschirm ist immer hell, unabhängig von System und Auswahl, mit dunklen Symbolen in der Statusleiste.
- Im Web ist das statische HTML hell. Im dunklen Design bleibt es verborgen, bis die App das Design gesetzt hat (`app/app/+html.tsx`).
- Pfeile und andere zurückhaltende Symbole: `colors.ink('#778277')`, in beiden Designs mindestens 3:1. Für Text ist die Farbe zu hell.
- Neue Werte in die Kontrastprüfung in `app/__tests__/theme.test.tsx` aufnehmen (mindestens 4,5:1 für Text, 3:1 für Eingaberahmen und Schalter).
- Statusleiste: `useStatusBarStyle()` verwenden. Schwarze Vollbildansichten setzen `<StatusBar style="light" />`. Karten bis zum oberen Rand brauchen `MapStatusBarScrim`, weil sie hell bleiben können.

## 9. Referenzen

- Umsetzung: [Onboarding](app/app/onboarding.tsx), [Schriftfamilien](app/constants/theme.ts).
- Visuelle Referenz: [Screenshots der fünf Schritte](docs/screenshots/guided-onboarding/README.md).
- [Duolingo-Ablauf](https://uidiscovery.com/studies/duolingo-onboarding): Erwartungen erklären, kurze Entscheidungen, sichtbarer Fortschritt.
- [Headspace-Fallstudie](https://growth.design/case-studies/headspace-user-onboarding/): freundliche Illustrationen und positive, am Nutzen orientierte Ansprache.

Die recherchierten Beispiele dienen als Muster für den Ablauf. Layout, Texte und Avatare sind für Harzer Wander Buddy gestaltet.

## Bewegung und Interaktion

- iPhones mit Liquid Glass und das iPhone Duo nutzen die Tab-Leiste des Systems (`SystemTabs`), mit Anfassen und Ziehen der Auswahl. Sie zählt zum sicheren Bereich: Listen laufen mit `useTabEdges` hinter dem Glas weiter, Knöpfe und Kartenhinweise bleiben darüber. Ältere iPhones, Android und Web behalten die eigene Leiste.
- Hauptaktionen reagieren beim Drücken in 100 ms mit einer Skalierung auf 97 % und kehren in 150 ms zurück. Deaktivierte Aktionen bleiben ruhig.
- Dialogkarten blenden in 180 ms von 97 % auf volle Größe ein. Die Stempelprägung behält ihre eigene Bewegung. Der Stempel setzt auch bei kurzem Tippen erst sichtbar auf (rund 400 ms, mit Haptik beim Aufsetzen) und hebt danach ab.
- Beim Schrittwechsel kommt der Inhalt in 240 ms von rechts, beim Zurückgehen von links. Der Weg beträgt 28 Punkte. Navigation und Fortschrittsanzeige bleiben stehen.
- Der Ladebildschirm setzt den nativen Splash unverändert fort (`app/components/launch-screen.tsx`). Beim ersten Start bleibt das Bild stehen, Begrüßung und „Los geht’s“ blenden in 240 ms ein, danach blendet das Bild in 240 ms zum Willkommensschritt über. Bei allen anderen Kaltstarts schließt sich die Fläche in 800 ms als Kreis um Buddy, der bis zuletzt ruhig stehen bleibt und sich dann auflöst. Die Ansicht darunter steht schon fertig und ist sofort bedienbar, sie schiebt sich nicht zusätzlich herein. Bei reduzierter Bewegung blendet das Bild in 240 ms über. Im Web gilt das nur für die Startadresse, nicht für direkt geöffnete Seiten.
- Aufklappbare Inhalte wechseln in 200 ms zur gemessenen Höhe. Für reine Positionswechsel verwenden wir Translationen.
- Ungültige Zugangsdaten lösen eine kurze horizontale Bewegung am Passwortfeld aus. Die Fehlermeldung bleibt auch ohne Bewegung verständlich.
- Gesten übernehmen beim Loslassen die Geschwindigkeit. Bildgalerien federn an den Rändern zurück. Gezoomte Bilder lassen sich unabhängig davon verschieben.
- Die Kopfkarten der Startseite sind ein echter Stapel (`HeroCarousel`): Die vordere Karte folgt dem Finger nach links oder rechts, die nächste liegt mit ihrem Inhalt dahinter und rückt dabei von 92 % auf volle Größe vor. Losgelassen fliegt die Karte weiter und legt sich nach hinten, ein abgebrochener Wisch federt zurück. Bei reduzierter Bewegung wechseln die Karten ohne Flug.
- Bestätigte Zustände pulsieren einmal auf 112 % (`ConfirmPulse`, 300 ms), etwa „Besucht“ oder eine wachsende Gruppe. Beim Laden, beim Zurücknehmen und bei reduzierter Bewegung bleibt der Puls aus.
- Nach dem Stempeln in der Detailansicht öffnet sich „Meine Besuche“. Sobald der Stempel abhebt, fliegt ein Häkchen in 700 ms vom Knopf zum neuen Besuch, dessen Zeile danach rund 2 Sekunden hervorgehoben ist (`useVisitReveal`). Liegt sie außerhalb des Bildes oder unter der Erfolgskarte, scrollt die Ansicht mit; eigenes Scrollen hat Vorrang. Bei reduzierter Bewegung entfällt der Flug, die Zeile steht sofort im Bild und ist hervorgehoben.
- Wechselt ein Icon seinen Zustand, blendet `IconSwap` in 180 ms über. Im Web kommt eine leichte Unschärfe dazu; React Native kann Ansichten auf iOS nicht weichzeichnen, dort bleibt es bei Deckkraft und Größe.
- Mehr Inhalt erscheint in derselben Fläche statt in einer neuen: `Expandable` für Abschnitte, `ResizeTransition` für Karten wie die Kartenauswahl (220 ms). Der Inhalt wird dabei maskiert.
- Wischzeilen geben am Ende mit wachsendem Widerstand nach. Solange eine Zeile ihre Aktionen zeigt, treten die anderen auf 60 % Deckkraft zurück.
- Ladeplatzhalter atmen gemeinsam zwischen 100 % und 55 % Deckkraft.
- Bedienelemente sind mindestens 48 × 48 groß (`Layout.touchTarget`). Stehen mehrere Icon-Aktionen eng nebeneinander, sind 40 in der Breite erlaubt, ohne überlappendes `hitSlop`.
- Im Web erscheint der erste Kartenhinweis nach 450 ms. Beim direkten Wechsel innerhalb von 400 ms entfällt die Wartezeit. Farbwechsel erfolgen ohne Zwischenfarben.
- Vibrationen laufen immer über `triggerHaptic` (`app/lib/haptics-preferences.ts`) und zeigen das Ergebnis einer Aktion: `success` beim Stempeln und Speichern, `error` bei Fehlschlag und beim Zurückrollen, `badgeEarned` für ein neues Abzeichen, `deleteConfirmed` nach dem Bestätigen einer Löschung. Meldungen innerhalb einer Sekunde sind nur einmal spürbar, ein Fehler kommt immer durch. Beim Stempeln wartet `success` mit `getStampLandingDelay()`, bis der Stempel aufsetzt. Nur die Kartenknöpfe Zoom +, Zoom − und Orten antworten schon beim Antippen leicht (`mapControl`). Scrollen, sonstiges einfaches Antippen, automatisches Speichern und die Häkchenlandung bleiben still. Eine Übertragung im Hintergrund ist nur bei einem abgelehnten Besuch spürbar.
- Bei reduzierter Bewegung bleiben Inhalte unmittelbar bedienbar. Druckfeedback erfolgt über Deckkraft, Fehler über Text und Farbe.
