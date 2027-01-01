# Premium für die Tourenautomatik

Premium ist gebaut und **ausgeschaltet**. Ohne `PREMIUM_ENABLED=true` im Backend
bleibt alles unbegrenzt und kostenlos, mit Anfahrt vom Standort und ohne Hinweis
auf Premium. Die [Preisstrategie](../founder/pricing-strategy.md) erklärt das Angebot.

## Kostenlos und Premium

| | Kostenlos | Premium |
|---|---|---|
| Tourenautomatik | 5 Berechnungen pro Kalendermonat | ohne Monatslimit |
| Start „Mein Standort“ | Runde beginnt und endet am nächsten passenden Parkplatz | zusätzlich Autofahrt zum Parkplatz und zurück, mit Fahrzeit und Strecke |
| Start an einem gewählten Parkplatz | vollständig | gleich |
| Stempeln, Karte, Freunde, Gruppenvergleich | vollständig | gleich |
| Manuelle Touren, GPX-Export, Offline-Daten | vollständig | gleich |
| Gespeicherte Touren | bleiben immer sichtbar | gleich |

Angeboten werden ein Jahresabo (Vorschlag 7,99 €) und ein Urlaubspass für 14 Tage
(Vorschlag 2,99 €, kein Abo). Beide enthalten dasselbe. Die App zeigt immer den
Preis aus dem Store. Einen Pass für Gruppen oder Freunde gibt es nicht.

## So verhält es sich

- **Zählung:** pro Konto und Kalendermonat in Deutschland. Eine Suche mit
  mehreren Vorschlägen zählt einmal, eine ohne Ergebnis oder mit Fehler nicht.
  In einer Gruppe zählt nur, wer sucht. Danach antwortet der Server mit 429.
- **Anfahrt:** Der Server entscheidet. Ohne Premium fragt er den BRouter nicht nach
  der Fahrt und liefert keine Felder dafür, nur `approachRequiresPremium: true`.
  Als Parkplatz gilt ein Start nur, wenn die Koordinaten auf sechs Nachkommastellen
  zu einem gespeicherten Parkplatz gehören.
- **Gäste** im Onboarding bekommen bei eingeschaltetem Premium keine Anfahrt. Sie
  werden nicht im Monat gezählt, für sie gelten die bisherigen Grenzen.
- **Urlaubspass:** genau 336 Stunden ab dem Kaufzeitpunkt. Wiederherstellen
  verlängert ihn nicht. Ein laufendes Jahresabo hat Vorrang. Nach dem Ablauf gelten
  wieder die fünf Berechnungen, bereits genutzte zählen mit.
- **RevenueCat nicht erreichbar:** Der zuletzt bestätigte Zugang (Tabelle
  `PremiumAccess`) gilt bis zu seinem eigenen Ende, länger nicht. Ein Konto ohne
  bestätigten Zugang nutzt die kostenlosen Berechnungen weiter. Sind sie
  aufgebraucht, antwortet der Server mit 503 statt 429. Die App bietet dann keinen
  Kauf an, damit niemand doppelt zahlt.
  Antwortet nur eine der beiden Abfragen (Abos, Käufe) nicht, gilt das nur für diese.
- **Erstattung oder Entzug** gilt ab der nächsten Abfrage.
- **Übernahme eines Altkontos:** Die Berechnungen beider Profile zählen zusammen,
  Premium wandert mit.

## Einrichtung

Paketname und Bundle-ID sind auf beiden Plattformen
`de.nordpfadsolutions.harzerwanderbuddy`.

| Store | Jahresabo | Urlaubspass |
|---|---|---|
| Apple | Abogruppe „Premium“, Produkt `hwb_premium_yearly` | Verbrauchsartikel `hwb_vacation_pass` |
| Google | Abo `hwb_premium`, Basisplan `yearly` mit automatischer Verlängerung | Einmalprodukt `hwb_vacation_pass` |
| RevenueCat Entitlement | `premium` | `vacation_pass` |
| Paket im Offering `premium` | `$rc_annual` | `vacation_pass` |

Die Produkt-IDs sind Vorschläge. Fest im Code stehen nur die Entitlements, das
Offering und die beiden Pakete.

**Der Pass darf nicht am Entitlement `premium` hängen.** RevenueCat gibt für einen
Verbrauchsartikel dauerhaft Zugriff. Deshalb hat der Pass ein eigenes Entitlement,
und der Server rechnet die 14 Tage selbst aus. In RevenueCat muss der Pass als
Verbrauchsartikel (consumable) eingestellt sein, sonst ist er nur einmal kaufbar.

1. Beide Apps und die Produkte im selben RevenueCat-Projekt verbinden.
2. Öffentliche SDK-Schlüssel in der EAS-Umgebung setzen, siehe
   [app/sample.env](../app/sample.env). Danach neue native Builds erstellen.
3. Einen geheimen **V2**-Schlüssel mit Leserecht für
   `customer_information:subscriptions` und `customer_information:purchases`
   anlegen. Schlüssel und Projekt-ID nur im Backend setzen, siehe
   [sample.env](../backend/hwb/sample.env).
4. Zuletzt `PREMIUM_ENABLED=true`. Fehlen Schlüssel oder Projekt-ID, meldet das der
   Start des Servers, und niemand kann Premium bekommen.

Sandbox-Käufe kosten nichts, zum Beispiel mit TestFlight. In Produktion zählen sie
deshalb nur für die Supabase-IDs in `REVENUECAT_SANDBOX_USERS`. Dort gehört das
Prüfkonto für Apple hinein, weil Apple in der Sandbox kauft.

## Technische Entscheidungen

- **Schnittstelle v2 im Backend.** v1 legt beim Lesen unbekannte Kunden an und zeigt
  Erstattungen von Einmalkäufen nicht eindeutig. v2 liefert `gives_access` und den
  Status `owned` oder `refunded`.
- **`react-native-purchases` 11 statt 12.** Version 12 unterstützt CocoaPods nicht
  mehr, der iOS-Build dieser App braucht es. Erst zusammen mit dem Umstieg auf
  Swift Package Manager anheben.
- **Kundenkennung** ist die Supabase-ID aus der geprüften Anmeldung, lokal ein Hash.
  Name und E-Mail-Adresse gehen nicht an RevenueCat.
- **Web** enthält das Kauf-SDK nicht. Ein in der App gekauftes Premium gilt dort auch.

## Lokal testen

Den Schlüssel des RevenueCat Test Store (`test_…`) als
`EXPO_PUBLIC_REVENUECAT_TEST_API_KEY` in die ignorierte Datei `app/.env.local`
eintragen und einen nativen Development Build verwenden. In Release-Builds
ignoriert die App diesen Schlüssel, weil das SDK dort sonst abstürzt.

Die automatischen Tests simulieren RevenueCat vollständig:
`backend/hwb/test/premium.test.js` und in der App `premium-screen.test.tsx` und
`revenuecat.test.ts`. **Noch nicht geprüft** sind echte Antworten von RevenueCat und
Käufe im Test Store oder in einer Sandbox.

## Vor dem Einschalten prüfen

- [ ] Ein Sandbox-Kauf auf Staging schaltet Premium frei. Wichtig: Eine falsche
      Projekt-ID beantwortet RevenueCat wahrscheinlich mit 404, dann gelten neue
      Konten still als kostenlos.
- [ ] Kauf, Abbruch, ausstehende Zahlung und Wiederherstellung auf iOS und Android.
- [ ] Kündigung mit Restlaufzeit, Ablauf, Erstattung und Zahlungsproblem.
- [ ] Pass zweimal nacheinander kaufen.
- [ ] Zwei App-Konten am selben Store-Konto: RevenueCat überträgt Käufe beim
      Wiederherstellen standardmäßig auf das neue Konto.
- [ ] Sandbox-Kauf eines nicht eingetragenen Kontos schaltet in Produktion nichts frei.

## Was rechtlich noch fehlt

Nur die Liste, keine fertigen Texte:

- Verkaufsbedingungen mit Anbieter, Leistung, Laufzeit, Verlängerung und Kündigung;
  Link zu den Nutzungsbedingungen (EULA) im App Store.
- Widerrufsbelehrung und Regelung zum sofortigen Beginn bei digitalen Leistungen.
- Datenschutz: RevenueCat, Apple und Google als Empfänger, Kaufdaten,
  Rechtsgrundlage, Speicherdauer, Übermittlung in die USA und Vertrag zur
  Auftragsverarbeitung.
- Löschung: Die Kontolöschung entfernt Zähler und bestätigten Zugang aus der
  Datenbank, **nicht** den Kunden bei RevenueCat und nicht das Abo im Store.
- Preisangaben und Pflichtangaben zum Abo in den Store-Einträgen.
