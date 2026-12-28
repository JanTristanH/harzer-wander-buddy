# Newsletter-Einwilligung

Stand: 25. Dezember 2026. Die App speichert nur die Einwilligung. Es gibt keinen Versand, keinen Dienst und keine Weitergabe von Adressen.

## Verhalten

- **Onboarding:** eigener Schritt vor dem Abschluss mit dem vollständigen Text, einem Link zur Datenschutzerklärung (dort steht der Verantwortliche) und den Antworten „Ja, zustimmen“ und „Nein, danke“. Beide Knöpfe sind gleich groß und gleich gefärbt, nichts ist vorausgewählt. Nur „Ja“ speichert eine Einwilligung, „Nein“ geht ohne Anfrage an den Server weiter. Passt der Text nicht auf den Bildschirm (große Schrift), wird „Ja“ erst aktiv, wenn sein Ende einmal zu sehen war; „Nein“ geht immer.
- Der Schritt entfällt, wenn schon eine Zustimmung besteht, keine E-Mail-Adresse hinterlegt ist, das Gerät offline ist oder der Text nicht geladen werden konnte. Er hält das Onboarding nie auf. Bleibt nach „Ja“ offen, ob der Server gespeichert hat, sagt die App das und verweist auf das Profil.
- **Profil unter „Einstellungen“:** derselbe Text mit einem Schalter als erste Einstellung. Der zuletzt bekannte Stand liegt je Konto im Anfragen-Cache der App und erscheint sofort; bei der Abmeldung wird er gelöscht. Er dient nur der Anzeige: Der Schalter bleibt gesperrt, bis der Server den Stand bestätigt oder korrigiert hat. Ohne gespeicherten Stand steht der gesperrte Schalter so lange auf „aus“. Offline oder nach einem Ladefehler erscheint ein Hinweis statt des Schalters. Die Karte reserviert ihre Höhe schon beim Laden. Dafür enthält `newsletter-consent-card.tsx` einen unsichtbaren Platzhaltertext; bei einer deutlich längeren Fassung auch ihn anpassen.
- Zustimmung und Widerruf werden sofort gespeichert.
- Gäste sehen die Einwilligung nicht, der Server lehnt sie ab. Ohne E-Mail-Adresse im Konto ist keine Zustimmung möglich.

## Warum Ja/Nein statt Kontrollkästchen

Verlangt ist eine eindeutige bestätigende Handlung (Art. 4 Nr. 11 DSGVO, Erwägungsgrund 32), keine bestimmte Form. Die [Leitlinien 05/2020 des EDSA](https://www.edpb.europa.eu/node/639_de) nennen einen Bildschirm mit „Ja“- und „Nein“-Auswahl als Weg sogar zu einer ausdrücklichen Einwilligung, sofern der Text sie klar benennt (Rn. 96, Beispiel 17), und kurz davor das Drücken eines Knopfes als Bestätigung am Telefon. Dass zwei Knöpfe in einer App genügen, folgt daraus, steht dort aber nicht wörtlich. Unzulässig wäre eine Voreinstellung (EuGH, C-673/17 „Planet49“). Das ist eine eigene Einschätzung, keine Rechtsberatung. Für den Versand bleibt die Bestätigung der Adresse nötig, siehe unten.

## Nachweis

`hwb.db.NewsletterConsents` enthält eine Zeile je Zustimmung: Nutzer, E-Mail-Adresse, Fassung des Textes, Zeitpunkt und Ort (`onboarding` oder `profile`), dazu Zeitpunkt und Ort des Widerrufs. Eine neue Zustimmung legt eine neue Zeile an, frühere Nachweise bleiben unverändert. Zeitpunkte setzt der Server.

Die Texte stehen mit ihrer Fassung in `backend/hwb/srv/newsletter-consent.js`. **Veröffentlichte Fassungen nie ändern oder löschen**, sondern eine neue ergänzen und `CURRENT_VERSION` umstellen. Die App zeigt den Text vom Server und schickt Fassung und Adresse mit; passen sie nicht mehr, antwortet der Server mit 409. Eine bestehende Zustimmung behält ihren Text und ihre Adresse, auch wenn sich die Adresse des Kontos ändert.

Zugriff haben nur `getNewsletterConsent`, `grantNewsletterConsent` und `withdrawNewsletterConsent` für das eigene Konto. Die Tabelle ist nicht über OData erreichbar und nicht Teil von `Users`; ältere App-Versionen können sie deshalb nicht überschreiben. Der Datenexport enthält alle Zeilen, die Kontolöschung entfernt sie, die Übernahme eines früheren Kontos nimmt sie mit.

## Deployment

Die Tabelle kommt neu hinzu, bestehende Tabellen bleiben unverändert.

- **Supabase:** Das Backend sperrt die Tabelle beim Start selbst für die Data API, siehe [automatische Absicherung](data-api-access-review.md). Danach die Meldungen `[cap-data-api]` im Log prüfen.
- **Rollback:** Ein älteres Backend startet danach nur mit `DEPLOY_ON_START=false`, weil CAP das Entfernen der Tabelle ablehnt.
- **Lokal:** `db.sqlite` enthält die Tabelle. Eine ältere `db.local.db` löschen, damit sie neu angelegt wird.

## Vor dem ersten Versand klären

Der Einwilligungstext nennt den App-Namen, aber nicht den Verantwortlichen mit Namen. Bei der nächsten Fassung ergänzen (Erwägungsgrund 42).

Eine Zustimmung gilt bisher nur als **erteilt, nicht als bestätigt**. Niemand hat geprüft, dass die Adresse der zustimmenden Person gehört.

1. **Bestätigung der Adresse (Double-Opt-in):** je Zeile ergänzbar, zum Beispiel mit den Feldern `confirmedAt` und einem Hash des Bestätigungstokens. Bestehende Zeilen bleiben dabei unbestätigt. Entscheiden, wie bereits Zustimmende um Bestätigung gebeten werden dürfen: Eine nachträgliche Bestätigungsmail kann selbst als unerlaubte Werbung gelten. Sehr alte, nie genutzte Zustimmungen vorher rechtlich prüfen lassen.
2. **Versanddienst:** auswählen, Auftragsverarbeitung, Region und Drittlandübermittlung klären, Datenschutzerklärung und Store-Angaben ergänzen.
3. **Empfänger:** ausschließlich Zeilen ohne `withdrawnAt` und mit Bestätigung, an die Adresse der Zeile. Direkt vor jedem Versand prüfen. Widerruf und Kontolöschung müssen auch beim Dienst wirken.
4. **Abmeldung in jeder E-Mail:** ohne Anmeldung nutzbar und als Widerruf gespeichert. Der Ort braucht dafür einen neuen Wert. Bis dahin per E-Mail eingehende Widerrufe manuell eintragen.
5. **Text:** Inhalte und Häufigkeit festlegen. Geht der Newsletter über Informationen und Werbung zur App hinaus, ist eine neue Zustimmung nötig, ebenso für das Auswerten von Öffnungen oder Klicks.
6. **Aufbewahrung nach Widerruf:** derzeit bis zur Kontolöschung. Eine kürzere Frist prüfen; nach der Kontolöschung gibt es keinen Nachweis mehr.
