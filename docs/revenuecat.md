# Harzer Wander Buddy Premium

Entwurf nach der [Preisstrategie](../founder/pricing-strategy.md). Ein automatisch
verlängerndes Jahresabo für die Tourenautomatik, Preisvorschlag in Deutschland
7,99 € pro Jahr. Manuelle Touren bleiben kostenlos. Der Urlaubspass bietet denselben Zugriff für einmalig 2,99 € (Preisvorschlag).

## Urlaubspass

Das Paket `vacation_pass` im Offering `premium` enthält den wiederholt
kaufbaren Einmalkauf `hwb_vacation_pass` (Test Store 2,99 USD). Für Apple und
Google dasselbe Produkt als Consumable einrichten. Nicht mit einem dauerhaften
Entitlement verknüpfen. Bei echten Käufen zeigt die App den jeweiligen Store-Preis.

Das Backend liest die Käufe aus `subscriber.non_subscriptions.hwb_vacation_pass`.
Der jüngste gültige Kauf gewährt ab `purchase_date` genau 336 Stunden Premium.
Die Anzeige verwendet die lokale Zeit des Geräts. Eine Wiederherstellung
ändert den Beginn nicht. Ein laufendes Jahresabo hat Vorrang. Nach Ablauf
gilt das verbleibende Monatskontingent, bereits genutzte Berechnungen bleiben
gezählt. Bei aktivem Premium blendet die App weitere Käufe aus.

## Einrichtung für den Sandbox-Test

Im [RevenueCat-Projekt Harzer Wanderbuddy](https://app.revenuecat.com/projects/142bea25/product-catalog/offerings/ofrng6ee4fc74f1)
existieren bereits das Offering `premium`, sein Paket `$rc_annual` und das
Test-Store-Produkt `hwb_premium_yearly` mit Entitlement `premium`. Der Testpreis
beträgt 7,99 USD jährlich. Die folgenden IDs für Apple und Google sind Vorschläge.

1. In App Store Connect für `de.kuestenbit.harzer-wander-buddy` eine Abogruppe
   „Premium“ mit dem Jahresprodukt `hwb_premium_yearly` einrichten.
2. In Google Play für `de.kuestenbit.harzerwanderbuddy` das Abo `hwb_premium`
   mit automatisch verlängerndem Jahresbasisplan `yearly` einrichten.
3. Beide Apps im selben RevenueCat-Projekt verbinden, die Produkte importieren
   und beide mit dem Entitlement `premium` verknüpfen. Im Offering `premium` beide Store-Varianten dem Paket `$rc_annual` zuordnen.
4. Die öffentlichen SDK-Schlüssel gemäß [sample.env](../app/sample.env) je
   Plattform setzen. Keine geheimen API-Schlüssel in die App übernehmen.
   Einen neuen nativen Development Build mit dem SDK erstellen.

Die [Checkliste für den Betreiber](app-release-checklist.md#revenuecat-vor-dem-livebetrieb) bündelt die offenen Schritte.

## Test Store in der App

Die isolierte Komponentenvorschau zeigt die Auswahl von [Jahresabo](screenshots/revenuecat/auswahl-jahresabo.png) und [Urlaubspass](screenshots/revenuecat/auswahl-urlaubspass.png) mit simulierten Angeboten.

In der Tourenautomatik einen Startpunkt auswählen und auf „Weiter“ tippen.
Unter der Gruppenauswahl zeigt die App das verbleibende Kontingent. „Premium
entdecken“ lädt den Urlaubspass und das Jahresabo. Die hervorgehobene Karte zeigt die Auswahl. Wenn beide Produkte verfügbar sind,
ist das Jahresabo vorausgewählt. Erst der gemeinsame Kaufbutton öffnet den Kaufdialog.
Im Test Store zeigt die App die geplanten deutschen Preise als Euro-Vorschau.
Der simulierte RevenueCat-Dialog kann weiterhin US-Dollar ausweisen.
Nach Kauf oder Wiederherstellung entscheidet das Backend über den Zugriff.

Für lokale Tests den öffentlichen Testschlüssel in der ignorierten
`app/.env.local` als `EXPO_PUBLIC_REVENUECAT_TEST_API_KEY` eintragen und
dem lokalen Backend als `REVENUECAT_API_KEY` übergeben. Im nativen Debug-Build
mit Basic-Login und CAP-Profil `dev-basic` verwenden beide Seiten als
Testkennung `dev-` plus SHA-256 der lokalen Benutzer-ID. Bei Supabase verwenden
beide die Supabase-UUID. Niemals einen geheimen Schlüssel in die App kopieren.

Der Kauf setzt die aktivierte Kontingentprüfung, eine auflösbare Identität und
konfigurierte Schlüssel in App und Backend voraus. Web zeigt nur den Status.
Ein lokaler iOS-Build mit Xcode 27 benötigt für ältere Pods gegebenenfalls
`IPHONEOS_DEPLOYMENT_TARGET=15.1` als xcodebuild-Parameter.

## Vor dem Verkauf

- Rechtstexte, Preise, Produktzuordnung und Store-Verwaltung prüfen.
- Auf beiden Plattformen Kauf, Abbruch, Wiederherstellung, Kontowechsel,
  Kündigung mit Restlaufzeit und Ablauf testen. Das Transferverhalten im
  RevenueCat-Projekt mit zwei App-Konten am selben Store-Konto prüfen.

Siehe [Expo-Integration](https://www.revenuecat.com/docs/getting-started/installation/expo)
und [SDK-Konfiguration](https://www.revenuecat.com/docs/getting-started/configuring-sdk).

## Fünf kostenlose Berechnungen

Pro Konto und Kalendermonat (Europe/Berlin) sind fünf erfolgreiche Suchen
kostenlos. Mehrere Vorschläge zählen zusammen einmal. Bei Gruppen zählt nur
das anfragende Konto. Leere Ergebnisse, Fehler, manuelle Planung und das
Speichern von Vorschlägen verbrauchen nichts. Ist das Kontingent ausgeschöpft,
weist der Server weitere Suchen vor der Berechnung mit HTTP 429 ab.

1. Die private Tabelle `hwb.db.TourAutomationUsage` mit dem CAP-Modell ausrollen.
2. Im Backend `REVENUECAT_API_KEY` für die RevenueCat-v1-Abfrage des
   Subscriber-Status setzen. Der Server verwendet die verifizierte Supabase-UUID.
   Ohne Schlüssel oder UUID gilt das kostenlose Kontingent für alle. Bei einem
   fehlgeschlagenen Abruf antwortet der Server mit 503.
3. `TOUR_QUOTA_ENABLED=true` zuerst in der Testumgebung setzen. Standardmäßig
   bleibt die bisherige Nutzung unverändert. Aktives Premium erlaubt unbegrenzt
   viele Berechnungen. Vor dem Produktionsstart einen Kauf und den Ablauf mit
   dem echten Store sowie die Zuordnung zum richtigen Konto prüfen.

## Simulatorprüfung

Der lokal signierte iOS-Debug-Build hat das [Kontingent](screenshots/revenuecat/kontingent.png)
und das [Jahresangebot](screenshots/revenuecat/jahresabo.png) mit dem Test Store
geladen. Eine lokale Anfrage ab „Parkplatz für 57“ mit zwei Stunden Zeitbudget
lieferte fünf Tourenvorschläge. Das Kontingent sank dabei von fünf auf vier.

Nach der fünften erfolgreichen Anfrage antwortete der Server mit HTTP 429.
Im [Testkauf](screenshots/revenuecat/testkauf.png) wurde ausschließlich
„Test valid purchase“ für das simulierte Jahresabo bestätigt. App und Backend
meldeten anschließend [Premium](screenshots/revenuecat/premium.png). Die
nächste Suche lieferte [fünf Vorschläge](screenshots/revenuecat/vorschlaege.png),
der Monatszähler blieb bei fünf. Nach dem Neustart bestätigte der Test Store
die [Wiederherstellung](screenshots/revenuecat/wiederherstellung.png) auf
demselben Simulator mit demselben Konto. Ein Gerätewechsel wurde nicht geprüft.

Die frühere [Ansicht beider Angebote](screenshots/revenuecat/urlaubspass.png) zeigt
die Komponente mit simuliertem Freikontingent und echten Test-Store-Preisen.
Die Passlaufzeit ist automatisiert getestet. Ein separater Einmalkauf im
Test Store steht aus.
