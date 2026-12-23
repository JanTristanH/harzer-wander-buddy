# Newsletter-Einwilligung

Stand: 23. Dezember 2026. Die App speichert nur die Einwilligung. Es gibt keinen Versand, keinen Dienst und keine Weitergabe von Adressen.

## Verhalten

- Onboarding im Schritt „Dein Name“ und Profil unter „Einstellungen“: derselbe Text, derselbe Schalter, nie vorausgewählt. Der Schalter steht über dem Text, im Onboarding direkt unter dem Namensfeld und im Profil als erste Einstellung. „Weiter“ funktioniert unabhängig davon.
- Zustimmung und Widerruf werden sofort gespeichert. Der Schalter zeigt nur den vom Server bestätigten Stand; er wird nicht offline zwischengespeichert. Offline oder nach einem Ladefehler erscheint im Profil ein Hinweis statt des Schalters, im Onboarding nichts.
- Gäste sehen die Einwilligung nicht, der Server lehnt sie ab. Ohne E-Mail-Adresse im Konto ist keine Zustimmung möglich.

## Nachweis

`hwb.db.NewsletterConsents` enthält eine Zeile je Zustimmung: Nutzer, E-Mail-Adresse, Fassung des Textes, Zeitpunkt und Ort (`onboarding` oder `profile`), dazu Zeitpunkt und Ort des Widerrufs. Eine neue Zustimmung legt eine neue Zeile an, frühere Nachweise bleiben unverändert. Zeitpunkte setzt der Server.

Die Texte stehen mit ihrer Fassung in `backend/hwb/srv/newsletter-consent.js`. **Veröffentlichte Fassungen nie ändern oder löschen**, sondern eine neue ergänzen und `CURRENT_VERSION` umstellen. Die App zeigt den Text vom Server und schickt Fassung und Adresse mit; passen sie nicht mehr, antwortet der Server mit 409. Eine bestehende Zustimmung behält ihren Text und ihre Adresse, auch wenn sich die Adresse des Kontos ändert.

Zugriff haben nur `getNewsletterConsent`, `grantNewsletterConsent` und `withdrawNewsletterConsent` für das eigene Konto. Die Tabelle ist nicht über OData erreichbar und nicht Teil von `Users`; ältere App-Versionen können sie deshalb nicht überschreiben. Der Datenexport enthält alle Zeilen, die Kontolöschung entfernt sie, die Übernahme eines früheren Kontos nimmt sie mit.

## Deployment

Die Tabelle kommt neu hinzu, bestehende Tabellen bleiben unverändert.

- **Supabase:** Neue Tabellen im Schema `public` können je nach Standardrechten über die Data API lesbar sein. Nach dem Deployment `backend/hwb/util/secureCapDataApi.sql` erneut anwenden und die Rechte prüfen, siehe [Rechteprüfung](data-api-access-review.md).
- **Rollback:** Ein älteres Backend startet danach nur mit `DEPLOY_ON_START=false`, weil CAP das Entfernen der Tabelle ablehnt.
- **Lokal:** `db.sqlite` enthält die Tabelle noch nicht. Bis zur nächsten Aktualisierung zeigt das Profil lokal den Ladefehler, sofern die Tabelle nicht angelegt wird.

## Vor dem ersten Versand klären

Eine Zustimmung gilt bisher nur als **erteilt, nicht als bestätigt**. Niemand hat geprüft, dass die Adresse der zustimmenden Person gehört.

1. **Bestätigung der Adresse (Double-Opt-in):** je Zeile ergänzbar, zum Beispiel mit den Feldern `confirmedAt` und einem Hash des Bestätigungstokens. Bestehende Zeilen bleiben dabei unbestätigt. Entscheiden, wie bereits Zustimmende um Bestätigung gebeten werden dürfen.
2. **Versanddienst:** auswählen, Auftragsverarbeitung, Region und Drittlandübermittlung klären, Datenschutzerklärung und Store-Angaben ergänzen.
3. **Empfänger:** ausschließlich Zeilen ohne `withdrawnAt` und mit Bestätigung, an die Adresse der Zeile. Direkt vor jedem Versand prüfen. Widerruf und Kontolöschung müssen auch beim Dienst wirken.
4. **Abmeldung in jeder E-Mail:** ohne Anmeldung nutzbar und als Widerruf gespeichert. Der Ort braucht dafür einen neuen Wert. Bis dahin per E-Mail eingehende Widerrufe manuell eintragen.
5. **Text:** Inhalte und Häufigkeit festlegen. Geht der Newsletter über Informationen und Werbung zur App hinaus, ist eine neue Zustimmung nötig.
6. **Aufbewahrung nach Widerruf:** derzeit bis zur Kontolöschung. Eine kürzere Frist prüfen; nach der Kontolöschung gibt es keinen Nachweis mehr.
