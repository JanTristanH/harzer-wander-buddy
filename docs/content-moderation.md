# Inhaltsfilter und Moderation

Profile (Name, Profilbild) und Touren (Name) sind für andere angemeldete Nutzer sichtbar. Damit erfüllt die App die Anforderungen an nutzergenerierte Inhalte aus [Apple Review Guideline 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content): eine Filtermethode vor der Veröffentlichung, Melden, Blockieren und eine zeitnahe Bearbeitung durch den Betreiber.

## Vorabprüfung vor der Veröffentlichung

| Inhalt | Verfahren | Was andere bis zur Prüfung sehen |
| --- | --- | --- |
| Profilname | Serverseitiger Wortfilter (`backend/hwb/srv/content-filter.js`) bei jedem Speichern. Ein Name mit unzulässigem Begriff wird mit HTTP 400 abgewiesen. | Den bisherigen Namen |
| Tourname | Derselbe Wortfilter beim Anlegen und Ändern einer Tour | Nichts; die Tour wird nicht gespeichert |
| Heftname (Stempelheft) | Derselbe Wortfilter beim Anlegen und Umbenennen eines Hefts | Nichts; das Heft wird nicht angelegt bzw. behält seinen Namen |
| Name aus der Anmeldung (OAuth) | Filter bei der Kontosynchronisierung. Bei einem Treffer wird der Name aus der E-Mail-Adresse abgeleitet, sonst „Wanderbuddy“ verwendet. | Den Ersatznamen |
| Standard-Avatar (Bär, Fuchs, Luchs) | Sofort sichtbar. Der Server veröffentlicht immer sein eigenes Original (`backend/hwb/srv/default-avatars.js`). | Den Avatar |
| Eigenes Profilbild (Upload) | Freigabe durch einen Admin (`backend/hwb/srv/profile-pictures.js`) | Das zuletzt freigegebene Bild oder kein Bild |
| Profilbild aus der Anmeldung (OAuth) | Der Server kopiert das Bild einmalig in ein eigenes Attachment. Danach durchläuft es dieselbe Freigabe. | Kein Bild |

### Wortfilter

Lange, eindeutige Begriffe gelten auch innerhalb eines Wortes. Erkannt werden auch Varianten mit Ziffern statt Buchstaben (`H1tler`) und gedehnten Buchstaben (`fuuuck`). Über Trennzeichen oder mehrere Wörter verteilt (`F.u.c.k`, `Sieg Heil`) gilt ein Begriff nur von einem Wortanfang bis zu einem Wortende. So bleiben „Ralf Uckermann“ und „Fisch-Lampe“ erlaubt. Ziffern und Satzzeichen werden zusätzlich als Trennzeichen gelesen (`Nazi88`, `Arsch!`). Kurze oder mehrdeutige Begriffe gelten nur als ganzes Wort. Die Doppelbuchstaben eines Begriffs bleiben erhalten. So bleiben z. B. „Wernigerode“, „Knut Teichmann“, „Jan Eger“, „Sascha“ und „Hasselfelde“ erlaubt. Ein Test lässt alle Stempel-, Parkplatz-, Tour- und Katalognamen aus den Seeds durch den Filter laufen; keiner darf abgewiesen werden. Neue Begriffe in `content-filter.js` ergänzen und in `backend/hwb/test/content-moderation.test.js` absichern.

### Profilbilder

- **Lesen:** Fremde Nutzer können ein Attachment nur lesen, solange es das freigegebene Profilbild einer Person ist (`ExternalUsers.pictureAttachment`). Eigentümer sehen ihre eigenen Bilder, Admins alle. Die Regel gilt für Listen, Schlüssel- und Medienabrufe über OData V4 und V2 sowie für den Bild-Cache. Der Cache prüft jeden Treffer mit der berechtigten Abfrage nach.
- **Einreichen:** Eingereicht werden kann nur ein eigenes, noch nicht eingereichtes Attachment. Der Server speichert den Verweis kanonisch (`/odata/v2/api/Attachments/<ID>/content`), sperrt das Attachment (`submittedAt`) und merkt sich den SHA-256-Hash der Bytes. Danach kann der Inhalt nicht mehr geändert werden (HTTP 409). Andere URLs werden nicht veröffentlicht. Verweist eine ältere App auf ein inzwischen abgelehntes und gelöschtes Bild, bleibt das aktuelle Bild bestehen und der Name wird trotzdem gespeichert.
- **Standard-Avatare:** Bär, Fuchs und Luchs haben je eine feste Attachment-ID mit einem gemeinsamen Original. Der Server legt es bei der ersten Auswahl aus `backend/hwb/catalogue/avatars` an. Nutzer können es nicht ändern, und Kontolöschung oder Moderation entfernen es nicht. Die App sendet nur den Verweis auf diese ID.
- **Standard-Avatare aus älteren App-Versionen:** Diese Apps kodieren den Avatar auf dem Gerät neu und laden ihn als `avatar-<name>` hoch. Ein Hash-Vergleich mit dem Original ist deshalb nicht möglich. Der Server vergleicht Dateiname und Bildinhalt mit seinem Original. Passen beide, setzt er das gemeinsame Original ein; die hochgeladene Datei bleibt privat. Passt eines nicht, wartet der Upload auf die Freigabe.
- **Freigeben oder ablehnen:** Der Admin bestätigt genau die Version, die er gesehen hat (Verweis und Hash). Weicht sie ab oder ist das Profil gesperrt, antwortet der Server mit 409. Eine Ablehnung löscht nur die eingereichte Datei, sofern kein Profil sie verwendet. Das freigegebene Bild bleibt.
- **Zurückziehen oder ersetzen:** Ein ersetztes oder zurückgezogenes Bild wird entsperrt und bleibt privat. Im Onboarding lässt es sich so erneut auswählen; dann wird es neu geprüft.
- **„Kein Bild“:** Diese Wahl wird dauerhaft gespeichert (`pictureOptOut`). Die Anmeldesynchronisierung übernimmt danach kein Anbieterbild mehr.
- **Anbieterbilder:** Kopiert werden nur HTTPS-Bilder von `*.googleusercontent.com` und `avatars.githubusercontent.com`. Der Abruf erlaubt höchstens 5 MB, keine Weiterleitungen und läuft nach 5 Sekunden ab. Jede Anbieter-URL wird nur einmal versucht (`providerPictureSource`). Ein abgelehntes Anbieterbild kommt deshalb nicht wieder.
- **Kontoübernahme:** Ein wartendes Bild und der Stand der Anbieterbilder gehen auf das übernommene Profil über. Ist eines der beiden Konten gesperrt, werden alle Bilder entfernt, auch wartende.
- **Bestandsdaten:** Beim Start verknüpft der Server bisherige hochgeladene Profilbilder als freigegeben (`pictureAttachment`) und sperrt sie. Externe Bild-URLs aus der Zeit vor der Prüfung bleiben sichtbar.

Die Person selbst sieht ihr neues Bild sofort: `getCurrentUser` und das eigene `Users`-Objekt liefern es mit `pictureInReview: true`. Alle anderen Lesewege nutzen nur das freigegebene Feld `picture`. Dazu gehören Profile, Freundeslisten, `$expand` auf Ersteller und Stempelbesuche.

## Moderationsweg für Admins

1. In der App **Administration → Profilbilder und Meldungen prüfen** öffnen (`/admin/moderation`). **Liste aktualisieren** lädt Warteschlange und Meldungen neu.
2. **Profilbilder zur Freigabe:** Die Ansicht zeigt jedes wartende Bild groß. Ein Ladefehler wird angezeigt, und **Freigeben** bleibt deaktiviert, bis das Bild geladen ist. **Ablehnen** verlangt eine Begründung, verwirft das Bild und löscht die Datei.
3. **Inhaltsmeldungen:** Nutzer melden ein Profil über „Melden oder blockieren“ auf der Profilseite (`/community-safety`). Nach Prüfung entfernt **Nach Prüfung Inhalte entfernen** Profilbild, Profilname, die Namen von Touren und Stempelheften und alle Bilder des Kontos, auch wartende. Außerdem sperrt die Aktion weitere Veröffentlichungen (`contentRestricted`). Auch hier ist eine Begründung Pflicht. Ist die Meldung unbegründet, schließt **Ohne Maßnahme abschließen** sie ab; das gemeldete Profil bleibt unverändert.
4. **Entscheidungen und Benachrichtigungen:** Die Liste zeigt die letzten 50 Entscheidungen mit Versandstatus. Fehlgeschlagene oder nicht konfigurierte E-Mails lassen sich mit **E-Mail erneut senden** auslösen.
5. **Gesperrte Konten:** Die Liste zeigt alle Konten mit Veröffentlichungssperre samt E-Mail-Adresse, damit sich eine Beschwerde zuordnen lässt. **Sperre aufheben** verlangt eine Begründung (siehe [Sperre aufheben](#sperre-aufheben)).
6. Nutzer können ein Profil jederzeit blockieren. Blockierte Profile und deren Touren sind gegenseitig ausgeblendet; Freundschaften werden entfernt.

**Reaktionszeit:** Die Warteschlange und die Meldungen werden mindestens einmal täglich geprüft. Meldungen über anstößige Inhalte werden innerhalb von 24 Stunden bearbeitet. Den verantwortlichen Admin und eine Vertretung vor dem Release in `docs/app-release-checklist.md` festhalten.

### Tägliche E-Mail an die Admins

Liegt Arbeit zum Freigeben vor, erhält jeder Admin einmal am Tag um 20 Uhr (Europe/Berlin) eine E-Mail (`backend/hwb/srv/admin-digest.js`). Ist nichts offen, kommt keine. Sie ergänzt die tägliche Prüfung und ersetzt sie nicht: Fällt der Auslöser oder der Versand aus, bleibt die E-Mail ebenfalls aus.

| Warteschlange | Gezählt wird | Link |
| --- | --- | --- |
| Profilbilder | Profile mit wartendem Bild (`pendingPicture`) | `/admin/moderation` |
| Profilmeldungen | `ContentReports` mit Status `open` | `/admin/moderation` |
| Hinweise zu Stempelstellen | `StampNotices` von Nutzern mit Status `pending` | `/admin` |

- **Inhalt:** Nur Anzahlen und Links, keine Namen, Bilder, Texte oder Kennungen. Nicht zugestellte Moderations-E-Mails zählen nicht mit, weil sich manche nie zustellen lassen und sonst täglich eine E-Mail auslösen würden. Sie stehen weiter unter **Entscheidungen und Benachrichtigungen**.
- **Empfänger:** Alle Konten mit Adminrolle und bestätigter Adresse in Supabase Auth, jeweils mit eigener E-Mail. Wer die Rolle erhält oder verliert, ist ab der nächsten E-Mail dabei oder nicht mehr dabei. Der Server speichert die Adressen dafür nicht.
- **Auslöser:** Der Server hat keinen eigenen Zeitplan, weil Cloud Run ohne Zugriffe keine Instanz betreibt. Ein externer Zeitauslöser sendet `POST /internal/admin-digest` mit `Authorization: Bearer <ADMIN_DIGEST_SECRET>`. Er ist noch einzurichten; bis dahin kommt keine E-Mail.
- **Antwort:** `200` mit `sent`, `nothing_open` oder `already_sent`, sonst `503` mit einem festen Fehlergrund, damit der Auslöser es erneut versucht. `401` bei falschem Schlüssel, `404`, wenn keiner eingerichtet ist. Antwort und Log enthalten keine Anzahlen und keine Adressen.
- **Höchstens eine E-Mail am Tag:** Der Idempotenzschlüssel bei Resend besteht aus dem Kalendertag in Berlin und dem Konto. Mehrfache Aufrufe senden deshalb nicht doppelt; nach einem Teilfehler erhalten nur die übrigen Admins noch eine E-Mail. Auch ein Testaufruf zählt: Hat er tagsüber eine E-Mail gesendet, kommt um 20 Uhr keine weitere.

| Variable | Inhalt |
| --- | --- |
| `ADMIN_DIGEST_SECRET` | Mindestens 32 zufällige Zeichen, als Secret in Cloud Run und beim Auslöser |

Zusätzlich müssen `RESEND_API_KEY` und `MODERATION_MAIL_FROM` gesetzt sein ([Versand einrichten](#versand-einrichten)).

### Entscheidungen per E-Mail

Inhaltsentfernung mit Sperre (`account_moderated`) und Ablehnung eines Profilbilds (`picture_rejected`) werden mit Begründung gespeichert (`ModerationDecisions`) und der betroffenen Person per E-Mail zugestellt (`backend/hwb/srv/moderation-decisions.js`, Text in `moderation-mail.js`).

- **Vor dem Absenden:** Der Admin gibt eine Begründung ein (20 bis 2000 Zeichen) und sieht danach die vollständige E-Mail, wie der Server sie erzeugt. Erst dann kann er entscheiden.
- **Schutz der meldenden Person:** Die E-Mail enthält weder Namen noch Meldungstext. Der Server weist Begründungen ab, die Name, E-Mail-Adresse oder Kennung der meldenden Person oder eine längere Passage der Meldung enthalten. Umschreibungen erkennt er nicht; darauf muss der Admin achten.
- **Empfänger:** Nur die bestätigte Adresse des Supabase-Anmeldekontos. Der Server ermittelt sie beim Versand und speichert sie nicht. Fehlt sie, steht das als Fehlergrund an der Entscheidung.
- **Umfang und Dauer der Sperre:** `contentRestricted` gilt je Konto ohne Enddatum. Gesperrt sind das Ändern von Profilname und Profilbild, das Anlegen und Ändern von Touren einschließlich der Route (`updateTourByPOIList`), das Anlegen und Umbenennen von Stempelheften und das Hochladen von Bildern. Erlaubt bleiben eigene Stempelbesuche und Notizen, das Löschen eigener Touren und Hefte, die Wahl des Primärhefts sowie Hinweise und Meldungen, die ein Admin vor einer Veröffentlichung prüft. Für Konten mit Adminrolle gilt die Sperre nicht. Ändert sich das Verhalten, muss auch der Mailtext angepasst werden.
- **Erneute Moderation:** Die Entscheidung speichert, was wirklich entfernt oder ersetzt wurde (`affected`) und ob die Sperre schon bestand (`restrictionExisted`). Der Mailtext richtet sich danach.
- **Maßnahme und Versand sind getrennt:** Die Maßnahme gilt sofort, auch wenn die E-Mail scheitert.

| Status | Bedeutung |
| --- | --- |
| `pending` | Wartet auf Versand oder den nächsten Versuch |
| `sent` | Von Resend angenommen (keine Zustellbestätigung) |
| `failed` | Endgültig gescheitert, Grund in `deliveryError` |
| `not_configured` | Versand ist nicht eingerichtet; später manuell auslösbar |
| `not_required` | Keine E-Mail vorgesehen (ohne Maßnahme abgeschlossen, Sperre aufgehoben) |
| `superseded` | Nicht mehr gesendet, weil die Sperre vorher aufgehoben wurde |

**Wiederholungen:** Der erste Versuch läuft noch in der Anfrage des Admins (höchstens zehn Sekunden), weitere im Webcontainer jede Minute, solange eine Instanz läuft und CPU hat, sowie im [Hintergrundjob](legal-audit.md#löschjob-für-cloud-run), falls eingerichtet. Höchstens fünf Versuche, 1, 5, 30 und 120 Minuten nach dem jeweils vorherigen. Bricht die Instanz während des letzten Versuchs ab, wird er nach sechs Stunden wiederholt. Dauerhafte Fehler wie ein abgelehnter Schlüssel oder eine fehlende Adresse werden nicht wiederholt. Jeder Versand trägt den Idempotenzschlüssel `moderation-decision/<ID>`. [Resend](https://resend.com/docs/dashboard/emails/idempotency-keys) merkt ihn sich 24 Stunden; deshalb endet die automatische Wiederholung nach 23 Stunden. Löst ein Admin den Versand danach manuell aus, obwohl die erste E-Mail ohne Bestätigung doch ankam, kann sie doppelt eintreffen. Die Ansicht weist darauf hin. Zeitfenster und Zuständigkeit werden direkt vor dem Versand erneut geprüft, falls der Lauf zwischendurch pausiert war. Eine Restunsicherheit bleibt, wenn die Instanz genau zwischen dieser Prüfung und dem Versand länger als eine Stunde stillsteht: Dann kann eine schon versendete E-Mail ausnahmsweise doppelt eintreffen.

**Löschung und Auskunft:** Es gelten die [Löschfristen](#löschfristen-für-meldungen-und-blockierungen); mit dem betroffenen Konto werden auch seine Entscheidungen gelöscht. `exportMyData` gibt sie der betroffenen Person ohne Verweis auf die Meldung und ohne den entscheidenden Admin (`decidedBy`) aus. Protokolliert werden nur Anzahlen.

**Ohne Maßnahme abgeschlossen:** Auch dieser Abschluss wird gespeichert (`no_action`, Status `not_required`), aber ohne Begründung und ohne E-Mail. `exportMyData` nennt ihn der gemeldeten Person nicht, ebenso wenig wie Meldungen anderer.

### Sperre aufheben

`liftContentRestriction` hebt `contentRestricted` auf, zum Beispiel nach einer berechtigten Beschwerde. Danach kann die Person wieder veröffentlichen. Gelöschte Bilder und ersetzte Namen werden nicht wiederhergestellt.

- **Protokoll:** Die Aufhebung wird als eigene Entscheidung (`restriction_lifted`) mit Begründung, Zeitpunkt und Admin gespeichert. Die ursprüngliche Entscheidung bleibt erhalten. Es gelten dieselben Löschfristen.
- **Begründung:** Sie steht im Datenexport der betroffenen Person. Der Server prüft sie wie andere Begründungen gegen alle noch gespeicherten Meldungen zum Konto.
- **Bereits aufgehoben:** Ist das Konto nicht gesperrt, antwortet der Server mit 409 und speichert nichts.
- **E-Mail:** Die Person wird nicht automatisch benachrichtigt. Noch nicht zugestellte E-Mails, die die Sperre ankündigen, werden gestoppt (`superseded`), weil ihr Inhalt nicht mehr stimmt.

### Versand einrichten

**Einrichtung (Betreiber):** Ohne diese Schritte bleibt der Status `not_configured`. Gesendet wird nur im Profil `production`, nie in Previews, Tests oder lokal.

| Variable | Inhalt |
| --- | --- |
| `RESEND_API_KEY` | Resend-Schlüssel mit reinem Senderecht, als Secret in Cloud Run |
| `MODERATION_MAIL_FROM` | Absender auf einer in Resend verifizierten Domain, z. B. `Harzer Wanderbuddy <name@domain>` |

Antworten und Beschwerden gehen an die Betreiberadresse aus `legal-content.js`. Das Tageslimit von Resend gilt gemeinsam mit den Kontomails, wenn beide dasselbe Resend-Konto nutzen.

### Löschfristen für Meldungen und Blockierungen

| Daten | Frist | Umsetzung |
| --- | --- | --- |
| Offene Profilmeldung (`ContentReports`, Status nicht `resolved`) | Keine; läuft nicht ab | Bleibt bis zum Abschluss oder bis eines der beiden Konten gelöscht wird |
| Abgeschlossene Profilmeldung (Status `resolved`) | 12 Monate nach Abschluss | `deleteExpiredReports` in `backend/hwb/srv/account-privacy.js` |
| Moderationsentscheidung mit Begründung (`ModerationDecisions`) | 12 Monate nach der Entscheidung (`decidedAt`) | `deleteExpiredReports`; Versandversuche verlängern die Frist nicht |
| Nutzerhinweis zu einer Stempelstelle (`StampNotices`), in Prüfung oder veröffentlicht | Keine; läuft nicht ab | Bleibt bis zum Abschluss oder bis das Konto gelöscht wird |
| Abgelehnter oder erledigter Nutzerhinweis (`rejected`, `resolved`) | 12 Monate nach Abschluss | `deleteExpiredReports` |
| Offizieller Hinweis (`source = official`) | Keine | Stammt nicht von Nutzern. Ausgeblendete Einträge (`removed`) müssen bleiben, sonst veröffentlicht der nächste Import sie wieder |
| Aktive Blockierung (`UserBlocks`) | Keine; läuft nicht ab | Bleibt bis zum Aufheben oder bis eines der beiden Konten gelöscht wird |
| Aufgehobene Blockierung | Sofort | `unblockUser` löscht die Zeile; es bleibt kein Verlauf |

- **Beginn der Frist:** Maßgeblich ist `modifiedAt`, das beim Abschluss gesetzt wird. Eine spätere Änderung startet die Frist neu. Sie kann sich so verlängern, aber nie verkürzen. Das gilt auch für Altbestand.
- **Wieder geöffnet:** Setzt ein Admin eine Profilmeldung über die API auf `open` zurück, läuft sie nicht mehr ab. Nach erneutem Abschluss zählen wieder volle 12 Monate.
- **Umfang:** Gelöscht wird nur die Meldung oder der Hinweis samt Text. Beide haben keine abhängigen Datensätze. Profile, Touren, Bilder und die Veröffentlichungssperre (`contentRestricted`) bleiben unverändert.
- **Ablauf:** Die Löschung läuft im Webcontainer: bei jedem Start und danach jede Stunde, höchstens je 100 Profilmeldungen, Hinweise und Entscheidungen je Durchlauf. Pausiert Cloud Run die CPU, holt der Container den fälligen Durchlauf bei der nächsten Anfrage nach. Ganz ohne Zugriffe verschiebt sich die Löschung bis dahin, außer der [Hintergrundjob](legal-audit.md#löschjob-für-cloud-run) ist eingerichtet; er erledigt sie mit. Protokolliert wird nur die Anzahl.

## Hinweis für App Review

> User-generated content is limited to profile names, profile pictures and tour names. Names are checked by a server-side word filter before they are saved. Users can pick one of three built-in avatars, which are served from our own files. All other new profile pictures, including pictures imported from Sign in with Apple/Google, are only visible to other users after an administrator has approved them; until then the image file itself is not accessible to other users. Users can report and block other profiles from the profile page ("Melden oder blockieren"). Reports and pending pictures are reviewed at least daily in the in-app admin moderation screen; we aim to remove offending content and restrict the account within 24 hours.

## API und Rechte

| Aktion / Entität | Berechtigung | Verhalten |
| --- | --- | --- |
| `GET PendingProfilePictures` | Admin | Wartende Bilder: `ID`, `name`, `picture` (freigegeben), `pendingPicture`, `pendingPictureHash`, `pendingPictureSince` |
| `POST reviewProfilePicture` | Admin | `{ "userId": "…", "picture": "<pendingPicture>", "hash": "<pendingPictureHash>", "approve": true }`; `false` lehnt ab, löscht die Datei und braucht `reason` |
| `PATCH Users('<eigene ID>')` | Besitzer | `name` wird gefiltert. Ein Standard-Avatar in `picture` gilt sofort, ein eigenes Attachment wird eingereicht, `picture: null` entfernt das Bild sofort. Admins veröffentlichen ihr eigenes Bild direkt. |
| `GET Attachments…` | angemeldet | Nur eigene Bilder und freigegebene Profilbilder; Admins alle |
| `PUT Attachments(<ID>)/content` | Eigentümer | 409, sobald das Bild eingereicht ist |
| `POST reportUser`, `blockUser`, `unblockUser` | angemeldet | unverändert |
| `POST moderateReportedUser` | Admin | `{ "reportId": "…", "reason": "…" }`; entfernt zusätzlich wartende Bilder; 409, wenn die Meldung nicht mehr offen ist |
| `POST previewModerationDecision` | Admin | `{ "reportId": "…", "reason": "…" }` liefert Betreff und Text; ohne `reportId` für ein abgelehntes Profilbild |
| `GET ModerationDecisions` | Admin | Entscheidungen mit Versandstatus, nur lesend |
| `POST retryModerationDecision` | Admin | `{ "decisionId": "…" }`; nur bei `failed` und `not_configured` |
| `GET RestrictedProfiles` | Admin | Gesperrte Konten: `ID`, `name`, `email`, nur lesend |
| `POST liftContentRestriction` | Admin | `{ "targetUser": "…", "reason": "…" }`; 404 bei unbekanntem Konto, 409, wenn es nicht gesperrt ist |
| `POST closeReport` | Admin | schließt eine offene Meldung ohne Maßnahme ab; sonst 409 |

Die Moderationsfelder sind über OData nicht schreibbar: `Users` legt nur `ID`, `name`, `picture` und `onboardingCompleted` offen, und `Attachments.submittedAt` ist schreibgeschützt.

`exportMyData` gibt das vollständige eigene Profil aus, einschließlich der eigenen Moderationsfelder (`pictureAttachment`, `pendingPicture*`, `providerPictureSource`, `pictureOptOut`, `contentRestricted`). Das ist bewusst so: Auch Moderationsangaben zur eigenen Person gehören zur Auskunft nach Art. 15 DSGVO. Fremde Daten enthält der Export nicht.

## Deployment

- **Schema:** Neue Felder `ExternalUsers.pictureAttachment`, `pendingPicture`, `pendingPictureAttachment`, `pendingPictureHash`, `pendingPictureSince`, `providerPictureSource`, `pictureOptOut` sowie `Attachments_local.submittedAt`. Die Migration läuft wie üblich mit `npm run deploy:postgres`; vorher eine Sicherung erstellen.
- **Erster Start:** Der Server verknüpft bestehende hochgeladene Profilbilder als freigegeben. Erst danach sind sie für andere wieder abrufbar. Kurz nach dem Start können fremde Profilbilder deshalb einmal nicht laden.
- **Sichtbarkeit:** Hochgeladene Bilder, die kein aktuelles Profilbild sind (z. B. ältere Profilbilder), sind ab jetzt nur noch für ihre Eigentümer sichtbar.
- **App-Versionen:** Ältere Apps senden weiterhin die volle Upload-URL. Der Server kanonisiert sie, und die Einreichung funktioniert unverändert.
- **Entscheidungen per E-Mail:** Neue Tabelle `ModerationDecisions`, bestehende Tabellen bleiben unverändert. Ältere App-Versionen senden keine Begründung; Moderation und Ablehnung antworten dort mit HTTP 400 und dem Hinweis, die App zu aktualisieren. Freigaben funktionieren weiter. Das Backend sperrt die neue Tabelle beim Start selbst für die Supabase Data API ([automatische Absicherung](data-api-access-review.md)).
- **Reihenfolge:** Erst das Backend, dann die neue App-Version ausliefern. Ein älteres Backend kennt die festen Avatar-IDs nicht.

## Offene Punkte

- Eine automatische Bilderkennung über einen externen Dienst ist nicht eingebunden. Sie verursacht Kosten und erfordert einen Auftragsverarbeitungsvertrag. Bis dahin prüft ein Mensch jedes eigene Bild.
- Bestehende Namen werden nicht nachträglich gefiltert; dafür bleiben Meldung und Moderation.
- Ersetzte Bilder bleiben privat gespeichert, bis das Konto gelöscht oder moderiert wird. Sie lassen sich so im Onboarding erneut auswählen.
