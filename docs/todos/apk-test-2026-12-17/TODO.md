# Android-APK-Test vom 16. und 17. Dezember 2026

Quelle ist der WhatsApp-Selbstchat, vom geteilten Sonderstempel am 16.12. um 22:12 bis zur Login-Referenz am 17.12. um 19:33. Die Uhrzeiten beziehen sich auf die Nachrichten. Die verlinkten Bilder liegen neben dieser Liste im Ordner `bilder`.

## Anmeldung und Onboarding

- [ ] **Gast-Animation abstimmen.** Der Chat vermerkt eine abweichende Animation im Gastmodus. Ablauf und Sollverhalten klären. (16.12., 22:14)
- [x] **Anmeldefehler beim Schrittwechsel zurücksetzen.** Auf „Dein Wandertyp“ steht weiterhin „Anmeldung fehlgeschlagen“. (16.12., 22:15) [Bild](bilder/16_2215_anmeldung.jpeg)
- [x] **„Konto erstellen“ leichter auffindbar machen.** Der Button am unteren Rand wurde als unintuitiv empfunden. Getrennte Tabs für Anmeldung und Registrierung als mögliche Lösung prüfen. (16.12., 22:17 und 17.12., 19:33) [Designreferenz](bilder/17_1933_login_referenz.jpeg)
- [x] **Kontomails lokalisieren.** Die Mailvorlagen waren auf Englisch. (16.12., 22:17) Deutsche Vorlagen wurden manuell in Supabase eingespielt. [Kontomails](../../supabase-auth-mails.md)
- [x] **Standard-Anzeigenamen korrigieren.** Nach der Registrierung erscheint eine ID. Erwartet wurde ein aus der E-Mail abgeleiteter Anzeigename. (16.12., 22:18)
- [x] **Avatar-Vorschau aktualisieren.** Mit ausgewähltem Luchs bleibt der obere Vorschaukreis leer. (16.12., 22:18) [Bild](bilder/16_2218_avatar_icon.jpeg) Korrektur umgesetzt (Vorschau nutzt das gebündelte Bild statt der `file:///android_res/`-URI), auf Android 15 mit Luchs und Fuchs geprüft. ([Web-Screenshot](../../screenshots/avatar-vorschau/luchs-vorschau.png))
- [x] **Speichern des Standardavatars auf Android reparieren.** Beim Weitergehen mit dem Luchs scheitert `Context.renderAsync` am Laden von `lynx.png` als Bitmap. (16.12., 22:18) [Bild](bilder/16_2218_avatar_speichern.jpeg)
- [x] **Links im Ablauf prüfen.** Die Notiz „Links in den Screens dir nicht müssen“ braucht eine Zuordnung. Der Gast-Screenshot zeigt Impressum, Datenschutz und Nutzungshinweise. (16.12., 22:20) [Bild](bilder/16_2215_anmeldung.jpeg)
- [x] **Fehlendes SSO auf Mobilgeräten prüfen.** (16.12., 22:50) Die ursprüngliche APK wurde vor dem Anlegen von `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS=google` in der EAS-Umgebung `preview` gebaut. Google-SSO wurde auf einem Mobilgerät erfolgreich geprüft. [Diagnose](mobiles-sso.md)

## Stempelstellen und Stempeln

- [x] **Horizontales Scrollen der Filter sichtbar machen.** In der Stempelstellenliste und im Stempelvergleich fremder Profile per Randverlauf, Schatten oder Scrollhinweis zeigen, dass weitere Filter vorhanden sind. (16.12., 22:13 und 22:48) [Stempelstellen](bilder/16_2213_filterleiste.jpeg) · [Profilvergleich](bilder/16_2248_filterverlauf.jpeg) Der Randverlauf ist in der Stempelstellenliste und im Profilvergleich umgesetzt. [PR #225](https://github.com/JanTristanH/harzer-wander-buddy/pull/225)
- [x] **Quellenzeile bei Sonderstempeln entfernen.** Die gesamte Zeile „Quelle“ aus der Sonderstempelansicht entfernen. Das geteilte „Kleine Schloss Blankenburg“ ist das Beispiel aus dem Test. (16.12., 22:12–22:14) Erledigt: Die Zeile „Offizielle Quelle · geprüft am …“ ist aus der Sonderstempelkarte entfernt, Jest-Test ergänzt und im Web am „Kleinen Schloss Blankenburg“ geprüft. [Screenshot](../../screenshots/sonderstempel-ohne-quellenzeile.png)
- [x] **Feedback beim normalen Stempeln stabilisieren.** Defekte Animation, Flackern, Synchronisierung und doppelte Erfolgsmeldung prüfen. Liste und Karte sollen den neuen Zustand ohne Flackern zeigen und die vorgesehene Animation abspielen. (16.12., 22:26–22:27) Erfolgsmeldung, Animation und Synchronisierung korrigiert. Native Haptik und Verhalten in der Android-APK noch am Gerät prüfen. [PR #272](https://github.com/JanTristanH/harzer-wander-buddy/pull/272) · [PR #273](https://github.com/JanTristanH/harzer-wander-buddy/pull/273)
- [x] **Besuche in Stempeldetails weiter oben anzeigen.** Änderungen nach dem Stempeln sollen dort sofort erkennbar sein. (16.12., 22:27)
- [x] **Stempelheft-Fotos zoombar machen.** In der Fotoansicht die Doppelseite vergrößern können. (16.12., 22:43) [Bild](bilder/16_2243_fotozoom.jpeg) Pinch-Zoom, Doppeltipp und Verschieben in der vergrößerten Ansicht sind umgesetzt. [PR #224](https://github.com/JanTristanH/harzer-wander-buddy/pull/224)
- [ ] **Einzeln gespeicherte Stempel auf weißem Hintergrund prüfen.** Gewünschtes Speicherformat und Hintergrund für den Ablauf am Stempelheft klären. (16.12., 22:43)
- [x] **Abschluss des Stempelheft-Ablaufs sichtbar machen.** Einen Erfolgsschritt mit einem klaren Weg aus dem Ablauf vorsehen. (16.12., 22:43) In Expo Web mit synthetischem Foto und simulierter API geprüft. [Abschluss mit Rückkehr zur Stempelliste](../../screenshots/stempelheft/abschluss.png)
- [x] **Kopfbereich der Mehrfachauswahl fixieren.** „Auswählen“ und die Aktionen müssen beim Scrollen sichtbar und vollständig bedienbar bleiben. (17.12., 08:53) [Bild](bilder/17_0853_auswaehlen.jpeg) [Web-Aufnahmen vom 17.12.](../../screenshots/mehrfachauswahl-kopf/README.md) und Jest-Test der React-Native-Komponente. Kein erneuter APK-Test.

## Touren

- [x] **Zeitregler direkt auf die Berührung reagieren lassen.** Der Regler soll am nächstliegenden Punkt des Rings aufsetzen und dem Finger ohne sichtbare Verzögerung folgen. (16.12., 22:20) [Bild](bilder/16_2220_zeitregler.jpeg) Webtest mit direktem Aufsetzen und Ziehen bestanden. Latenz auf Android noch prüfen.
- [x] **Leichtes haptisches Feedback am Zeitregler ergänzen.** (16.12., 22:20) [Bild](bilder/16_2220_zeitregler.jpeg) Leichter Impuls und „Aus“ mit gemockter Haptik-API geprüft. Gerätetest steht aus.
- [x] **Eingaben bei offener Android-Tastatur sichtbar halten.** Im Tourenassistenten verdeckt die Tastatur den Eingabebereich unter „Zeit & Start“. (16.12., 22:21) [Bild](bilder/16_2221_tastatur.jpeg)
- [x] **„Weitere Optionen“ in der Tourenautomatik aufklappen.** Nach dem Antippen waren keine Einstellungen zu sehen. (16.12., 22:21)
  - **Korrektur vom 18.12.** Der [Einstieg](../../screenshots/tourenoptionen/einstieg.png) bleibt unter der Startpunktsuche. [Vorher](../../screenshots/tourenoptionen/vorher.png) wechselte der Pfeil, während die Felder außerhalb des sichtbaren Bereichs lagen. Beim Öffnen scrollt die Ansicht jetzt zu den [drei Einstellungen](../../screenshots/tourenoptionen/offen.png). Geprüft in Expo Web mit Testdaten (360 × 640) und mit [Jest](../../../app/__tests__/tour-automation-flow.test.tsx). Bei „Stempeljagd“ öffnet er sich, damit die Vorgabe von zwei Stempeln sichtbar ist.
  - **Gehstrecke** begrenzt die Kilometer zu Fuß unabhängig vom Zeitbudget (Standard 20 km). So lässt sich auch bei viel Zeit eine kurze Runde planen.
  - **Mindestzahl** verlangt 1 bis 20 verschiedene passende reguläre Stempel (Standard 1). In Gruppen entscheidet die Auswahl, ob sie mindestens einer Person oder allen fehlen müssen.
  - **Fahrten zwischen Parkplätzen** sind standardmäßig aus. Wer mehrere Runden verbinden möchte, kann sie erlauben. Die Fahrzeit zählt zum Zeitbudget, die gefahrenen Kilometer zählen nicht zur Gehstrecke.
  - Geprüft im [Tourenassistenten](../../../app/app/tours/automatic.tsx) per Codeprüfung und mit [Berechnungstests](../../../backend/hwb/test/tour-automation.test.js) und [API-Tests](../../../backend/hwb/test/tour-automation-api.test.js). Kein erneuter APK-Test.
- [ ] **Initialen Kartenzoom der Tourenvorschläge korrigieren.** Bei „Runde bei Liebesbank“ war die Karte zunächst auf Deutschland herausgezoomt. (16.12., 22:22) [Bild](bilder/16_2222_kartenzoom.jpeg) Die Höhenprüfung ist in develop. Die erste Einpassung auf Android mit Google Play Services noch am Gerät prüfen. [PR #277](https://github.com/JanTristanH/harzer-wander-buddy/pull/277)
- [ ] **Android-Absturz beim Öffnen der Tourenvorschläge reproduzieren.** Der Absturz wurde zusammen mit dem falschen Startzoom gemeldet. (16.12., 22:22) [Bild davor](bilder/16_2222_kartenzoom.jpeg) Android 15, lokale Teststrecke ohne Google Play Services: Öffnen und Wechseln ohne Absturz. Jest reproduziert einen verfrühten Kamerabefehl bei Breite null, jetzt abgesichert. Zusammenhang mit dem Absturz unbestätigt. Bei erneutem Absturz mit aktiver Karte Logcat sichern.
- [x] **Vorschlagsnavigation besser bedienbar machen.** Links- und Rechts-Tasten vergrößern und die Position in der Reihenfolge klar anzeigen. Web/Jest geprüft, APK-Test offen. (16.12., 22:23) [Bild](bilder/16_2222_kartenzoom.jpeg)
- [ ] **GIF nach Tabwechsel erneut abspielen.** Betroffenes GIF und Tabwechsel klären. (16.12., 22:32)
- [x] **Bottom Sheet beim Tippen in der manuellen Tourenerstellung schließen.** Das Schließen soll auch bei einem Tipp außerhalb der Karte funktionieren. (16.12., 22:35) Geprüft in Expo Web mit Chromium und lokalen Testdaten, nicht auf Android.
- [x] **Icons im Menü „Touraktionen“ vereinheitlichen.** Aktuell hat nur der GPX-Export ein Icon. (16.12., 22:36) [Bild](bilder/16_2236_touraktionen.jpeg)
- [ ] **Vollbildmodus der Tour prüfen.** Die korrigierte Chatnotiz lautet „Vollbild geht … nicht“. (16.12., 22:36) [Touransicht](bilder/16_2236_touraktionen.jpeg) „Ganze Route anzeigen“ klappt die Details bis zum Griff ein. Auf Android 15 mit lokalen Testdaten geprüft, auch das Wiederöffnen. [Vorher](../../screenshots/tour-vorschlag-android.png) · [Nachher](../../screenshots/tour-karte-android.png). Die Einpassung der Route mit Google Play Services bleibt offen.
- [x] **„Tour teilen“ direkt erreichbar machen.** Die Teilen-Aktion in der Touransicht analog zur Teilen-Aktion bei POIs direkt anzeigen. (16.12., 22:36)
- [x] **Touraktionsdialog bei einem Tipp daneben schließen.** (16.12., 22:37) [Bild](bilder/16_2236_touraktionen.jpeg)
- [x] **Buddy-Empfehlungen mit Routenvorschau versehen.** In der Tourenliste fehlt links neben dem Text die Vorschau. Die Notiz nennt die Strecke ohne Kartenhintergrund als gewünschte Darstellung. (16.12., 22:38) [Bild](bilder/16_2238_buddyempfehlung.jpeg)
- [x] **Ersteller einer Tour sichtbar machen.** (16.12., 22:38) [Tourdetails](../../screenshots/tour-ersteller.png) · Geprüft mit Jest und isoliert in Chrome mit Testdaten, kein APK-Test.
- [x] **Tour-Bottom-Sheet weiter einklappen können.** Der kleinste Zustand lässt noch zu viel Fläche belegt. (16.12., 22:39) Die Details lassen sich bis zum Griff einklappen. Kameraposition beim Einklappen auf Android nachprüfen. [PR #277](https://github.com/JanTristanH/harzer-wander-buddy/pull/277)
- [x] **Position beim Zurückgehen aus einer Tour erhalten.** Den vorherigen Stand im Touren-Tab wiederherstellen, einschließlich Untertab und Scrollposition, soweit relevant. (17.12., 08:52) Geprüft in Expo Web mit Chromium und simulierten Touren. „Entdecken“ und die Scrollposition blieben beim Zurückgehen erhalten.
- [x] **Erstellungsanimation der Tourenautomatik mindestens einmal vollständig abspielen.** (17.12., 09:01) Geprüft mit Jest und isoliert in Expo Web (Chrome, simulierte Antworten), nicht auf Android.
- [x] **„Wandern“-Legende als Kartenhinweis gestalten.** Die Anzeige links oben wirkt wie eine Schaltfläche. (17.12., 09:01) [Bild](bilder/17_0901_legende.jpeg)

## Karte und Offline-Nutzung

- [x] **„Filter komisch“ auf den Besuchsstatus der Karte eingegrenzt.** (16.12., 22:28) Angemeldet „Unbesucht“ wählen und aus dem Stempeldetail eine unbesuchte Stelle erstmals auf der Karte öffnen. Der Status springt auf „Alle“, obwohl die Stelle zum Filter passt. Dasselbe passiert bei „Besucht“ und einer besuchten Stelle. Der Direktlink mit `stampId` setzt den Status immer zurück. Typ und Thema bleiben erhalten, wenn sie passen. In der isolierten Kartenlogik geprüft. Ob das die ursprüngliche Beobachtung erklärt, ist ohne erneuten APK-Test offen.
  - [ ] Beim Öffnen aus dem Stempeldetail einen passenden Besuchsstatus beibehalten. Bei einem Konflikt weiterhin auf „Alle“ wechseln, damit das Ziel sichtbar ist.
- [x] **Leeren Kartenausschnitt verständlich behandeln.** Wenn kein POI sichtbar ist, einen Hinweis mit einer Aktion zum Zurücksetzen anbieten. (16.12., 22:29) [Hinweis](../../screenshots/leerer-kartenausschnitt/hinweis.png) und [Zurücksetzen](../../screenshots/leerer-kartenausschnitt/reset.png) in Expo Web mit Chrome und simulierten Gastdaten geprüft. Kein erneuter APK-Test.
- [ ] **Google-Maps-Anzeige unten links prüfen.** Klären, ob das Logo vom Touren-Bottom-Sheet abgeschnitten wird, wie es im Screenshot aussieht, oder etwas anderes gemeint ist. (16.12., 22:51) [Kartenansicht](bilder/16_2222_kartenzoom.jpeg) Den Abstand zum Logo auf Android mit dem Stand aus develop prüfen. [PR #277](https://github.com/JanTristanH/harzer-wander-buddy/pull/277)
- [ ] **Android-Cache in der aktuellen APK nachmessen.** Der Screenshot der älteren Version 2.2.0 zeigt 97,78 MB Cache und 406 MB Gesamtbelegung. (17.12., 07:42) [Bild](bilder/17_0742_cache.jpeg)
- [x] **Parkplatzmarker so deutlich wie Stempelmarker hervorheben.** (17.12., 08:40) Geprüft mit Leaflet-Canvas in Chrome (isoliert, ohne Kartenkacheln) und nativen Jest-Komponententests. APK offen.
- [x] **Position der Offline-Karte in der Oberfläche überarbeiten.** Sie ist zu präsent. Gewünschten Zugang und Erwartungen an bereits gecachte Kartendaten klären. (17.12., 08:50) Auf Mobilgeräten ist der Offline-Zugang jetzt bei den Kartenwerkzeugen. Öffnen und Verlassen wurden auf Android 15 geprüft. [PR #279](https://github.com/JanTristanH/harzer-wander-buddy/pull/279)
- [x] **„Karte aktualisieren“ online beibehalten.** (17.12., 08:50) Der Button stößt die Aktualisierung aktiver Abfragen für Karte, Stempelliste und Profil sofort an, auch vor dem nächsten automatischen Abruf der Karte nach fünf Minuten. Offline zeigt er nur einen Hinweis. Er lädt keine Kartenkacheln herunter und aktualisiert keine Offline-Pakete. Beide Pfade im isolierten Handler geprüft.
- [ ] **Marker beim langsamen Verschieben früher rendern.** Außerhalb des sichtbaren Kartenausschnitts etwa eine Markerbreite Puffer verwenden, damit Marker am Rand nicht plötzlich auftauchen. (17.12., 08:55) Der Vorlauf für Parkplatzmarker wurde auf der Webkarte korrigiert. Das gemeldete Verhalten auf Android noch nachprüfen. [PR #279](https://github.com/JanTristanH/harzer-wander-buddy/pull/279)

## Freunde und Profile

- [x] **Ladezustand auf die gesendete Freundschaftsanfrage begrenzen.** Beim Senden in „Freunde finden“ gehen aktuell alle Anfrage-Buttons gleichzeitig in den Ladezustand. Nur der Button beim ausgewählten Profil soll den Sendevorgang anzeigen. (16.12., 22:40) [Bild](bilder/16_2240_freundschaftsanfragen.png)
- [x] **Freunde-Untertabs per horizontalem Swipe wechseln.** (16.12., 22:41)
- [x] **Profilrahmen am Profilbild auswählen und Abzeichenplätze tauschen können.** Der obere Profilbereich soll die Rahmenauswahl anbieten. Bereits platzierte Abzeichen sollen sich zwischen den sichtbaren Plätzen vertauschen lassen. (16.12., 22:45) [Profilrahmen](bilder/16_2245_profilrahmen.jpeg) · [Abzeichenplätze](bilder/17_profilabzeichen.jpeg) Geprüft in Expo Web mit Chromium und Testdaten (414 × 896).
- [x] **Öffnen der „Technischen Details“ reparieren.** Der Eintrag im Profil reagierte im Test nicht wie erwartet. (16.12., 22:46)
- [x] **Vibrationseinstellung vereinfachen.** Nur „An“ mit starker Vibration und „Aus“ anbieten. Test-Button entfernen. (16.12., 22:46)
- [x] **Themenhefte und Themenwege für Nicht-Admins prüfen.** Klären, ob der betreffende Einstieg Admins vorbehalten sein soll. (16.12., 22:47)
  - **Ergebnis vom 18.12.** Den Einstieg in Profil und Abzeichenalbum für alle Angemeldeten beibehalten. [Themenhefte & Themenwege](../../../app/app/theme-booklets.tsx) zeigt veröffentlichte Sammlungen mit dem eigenen Fortschritt. Gäste werden zur Anmeldung aufgefordert.
  - Nur Admins dürfen die zugrunde liegenden Sammlungen und Zuordnungen direkt abrufen, den Zuordnungsbericht lesen und Sammlungen bearbeiten oder veröffentlichen. Geprüft anhand der [Zugriffsregeln](../../../backend/hwb/srv/hwb-service.cds) und mit [API-Tests](../../../backend/hwb/test/theme-collections.test.js) für getrennte Nutzerfortschritte, verborgene Entwürfe und abgewiesene Verwaltungszugriffe. Kein erneuter APK-Test.
- [x] **Platz für den Profilrahmen beim Android-Kaltstart von Anfang an reservieren.** Der später gerenderte Rahmen verschiebt den Inhalt. (17.12., 07:31)
- [x] **Annahme einer Freundschaftsanfrage sichtbar bestätigen.** Die Anfrage verschwindet derzeit unmittelbar. Einen sichtbaren Status „Angenommen“ oder einen animierten Übergang in die Freundesliste prüfen. (17.12., 08:43)
- [x] **Fremde Nutzerprofile übersichtlicher gliedern.** Tabs wurden als mögliche Struktur vorgeschlagen. (17.12., 08:44) Fremde Profile sind in Übersicht und Stempelvergleich gegliedert. [PR #276](https://github.com/JanTristanH/harzer-wander-buddy/pull/276)
- [x] **Profilauswahl bei Meldungen verständlicher machen.** Name und Bild anzeigen, die technische ID aus der Oberfläche entfernen und die Auswahl nach erfolgreicher Meldung zurücksetzen. (17.12., 08:45)
- [x] **Profilauswahl beim Blockieren anpassen.** Name verwenden, das Bild ausblenden und das Zurücksetzen der Auswahl wie beim Melden prüfen. (17.12., 08:45)

## Allgemein, Einladungen und Verwaltung

- [ ] **Pfeile vereinheitlichen.** Die Notiz nennt inkonsistente Pfeile. Betroffene Ansichten und Pfeiltypen klären. (16.12., 22:45)
- [ ] **Darstellung von Umlauten prüfen.** Die Notiz nennt „Ös und äs“. Betroffenen Text oder Suchablauf klären. (17.12., 08:42)
- [x] **Social Preview des App-Einladungslinks verbessern.** Die Vorschau zeigt „Harzer Wanderbuddy App öffnen“. Das Vorschau-Motiv und den Text für geteilte Einladungen prüfen. (17.12., 08:48)
- [x] **Defektmeldungen für Admins zentral verwaltbar machen.** Alle Meldungen einsehen und eine automatisch erstellte Meldung entfernen können. (17.12., 08:58) Verwaltung und Archiv sind auf `develop`. Die Android-Prüfung steht aus. [PR #278](https://github.com/JanTristanH/harzer-wander-buddy/pull/278)

## Reihenfolge vor dem nächsten APK-Build

1. **Vor dem Build:** Beim Öffnen aus dem Stempeldetail einen passenden Besuchsstatus beibehalten. Bei einem Konflikt weiterhin auf „Alle“ wechseln, damit der Zielstempel sichtbar ist.
2. **Weitere Vorarbeiten:** Betroffene Stellen für Umlaute und Pfeile ermitteln. Für Gast-Animation, GIF und einzeln gespeicherte Stempel zuerst den betroffenen Ablauf und das Sollverhalten klären.
3. **Touren auf der neuen APK:** „Runde bei Liebesbank“ mit Google Play Services öffnen. Absturz, erste Einpassung, Vollbild, Google-Maps-Logo und Kameraposition beim Einklappen prüfen. Bei einem erneuten Absturz Logcat sichern. „Weitere Optionen“ und das Scrollen zu den Einstellungen auf Android nachprüfen.
4. **Karte und weitere Nachtests:** Besuchsfilter, Marker beim langsamen Verschieben und Cache-Größe prüfen. Defektverwaltung und Stempelfeedback einschließlich nativer Haptik nachtesten.

## Rückfragen

1. Welche Ansichten oder Texte meinst du mit „Pfeile inkonsistent“ und „Ös und äs“? Welches GIF blieb nach welchem Tabwechsel stehen?
2. Was genau soll beim Stempelheft gespeichert werden, und welcher Schritt soll den Erfolgsbildschirm auslösen?
3. Meinst du mit „Google Maps komisch unten links“ das vom Sheet teilweise verdeckte Logo?
4. Welche Gast-Animation ist gemeint, und welche Links sollen aus welchen Screens raus? Ist mobil neben Google ein weiterer SSO-Anbieter gewünscht?
