# Inhaltsfilter und Moderation

Profile (Name, Profilbild) und Touren (Name) sind für andere angemeldete Nutzer sichtbar. Damit erfüllt die App die Anforderungen an nutzergenerierte Inhalte aus [Apple Review Guideline 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content): eine Filtermethode vor der Veröffentlichung, Melden, Blockieren und eine zeitnahe Bearbeitung durch den Betreiber.

## Vorabprüfung vor der Veröffentlichung

| Inhalt | Verfahren | Was andere bis zur Prüfung sehen |
| --- | --- | --- |
| Profilname | Serverseitiger Wortfilter (`backend/hwb/srv/content-filter.js`) bei jedem Speichern. Ein Name mit unzulässigem Begriff wird mit HTTP 400 abgewiesen. | Den bisherigen Namen |
| Tourname | Derselbe Wortfilter beim Anlegen und Ändern einer Tour | Nichts; die Tour wird nicht gespeichert |
| Name aus der Anmeldung (OAuth) | Filter bei der Kontosynchronisierung. Bei einem Treffer wird der Name aus der E-Mail-Adresse abgeleitet, sonst „Wanderbuddy“ verwendet. | Den Ersatznamen |
| Profilbild (Upload oder Standard-Avatar) | Das neue Bild wartet in `ExternalUsers.pendingPicture`, bis ein Admin es freigibt. | Das zuletzt freigegebene Bild oder kein Bild |
| Profilbild aus der Anmeldung (OAuth) | Wie ein hochgeladenes Bild in der Warteschlange. Ein abgelehntes Anbieterbild wird bei späteren Anmeldungen nicht erneut eingereiht. | Kein Bild |

Der Wortfilter erkennt auch Varianten mit Trennzeichen, Ziffern statt Buchstaben (`H1tler`) und gedehnte Buchstaben. Kurze, mehrdeutige Begriffe gelten nur als ganzes Wort, damit z. B. „Sascha“ oder „Hasselfelde“ erlaubt bleiben. Die Begriffsliste lässt sich in `content-filter.js` erweitern. Für einen neuen Begriff einen Test in `backend/hwb/test/content-moderation.test.js` ergänzen.

Die Besitzerin oder der Besitzer sieht das eigene neue Bild sofort (`getCurrentUser`, eigenes `Users`-Objekt mit `pictureInReview: true`). Alle anderen Lesewege lesen nur das freigegebene Feld `picture`. Dazu gehören Profile, Freundeslisten, Touren-Ersteller und Stempelbesuche.

## Moderationsweg für Admins

1. In der App **Administration → Profilbilder und Meldungen prüfen** öffnen (`/admin/moderation`).
2. **Profilbilder zur Freigabe:** Jedes wartende Bild mit Name und Einreichungszeitpunkt. **Freigeben** veröffentlicht das Bild. **Ablehnen** verwirft es und löscht das hochgeladene Bild. Hat die Person ihr Bild seit dem Laden der Liste geändert, antwortet der Server mit HTTP 409; dann die Liste neu laden.
3. **Inhaltsmeldungen:** Nutzer melden ein Profil über „Melden oder blockieren“ auf der Profilseite (`/community-safety`). Nach Prüfung entfernt **Nach Prüfung Inhalte entfernen** Profilbild, Profilname, Tourennamen und Bilder des Kontos. Außerdem sperrt die Aktion weitere Veröffentlichungen (`contentRestricted`).
4. Nutzer können ein Profil jederzeit blockieren. Blockierte Profile und deren Touren sind gegenseitig ausgeblendet; Freundschaften werden entfernt.

**Reaktionszeit:** Die Warteschlange und die Meldungen werden mindestens einmal täglich geprüft. Meldungen über anstößige Inhalte werden innerhalb von 24 Stunden bearbeitet. Den verantwortlichen Admin und eine Vertretung vor dem Release in `docs/app-release-checklist.md` festhalten.

## Hinweis für App Review

> User-generated content is limited to profile names, profile pictures and tour names. Names are checked by a server-side word filter before they are saved. New profile pictures, including pictures imported from Sign in with Apple/Google, are only visible to other users after an administrator has approved them. Users can report and block other profiles from the profile page ("Melden oder blockieren"). Reports and pending pictures are reviewed at least daily in the in-app admin moderation screen; offending content is removed and the account is restricted within 24 hours.

## API

| Aktion / Entität | Berechtigung | Verhalten |
| --- | --- | --- |
| `GET PendingProfilePictures` | Admin | Wartende Bilder: `ID`, `name`, `picture` (freigegeben), `pendingPicture`, `pendingPictureSince` |
| `POST reviewProfilePicture` | Admin | `{ "userId": "…", "picture": "<geprüftes pendingPicture>", "approve": true }`; `false` lehnt ab und löscht das hochgeladene Bild |
| `PATCH Users('<eigene ID>')` | Besitzer | `name` wird gefiltert; ein neues `picture` landet in der Warteschlange, `picture: null` entfernt das Bild sofort |
| `POST reportUser`, `blockUser`, `unblockUser` | angemeldet | unverändert |
| `POST moderateReportedUser` | Admin | entfernt zusätzlich ein wartendes Bild |

## Deployment

Das Schema erhält die Felder `ExternalUsers.pendingPicture`, `pendingPictureSince` und `rejectedPicture`. Die Migration läuft wie üblich mit `npm run deploy:postgres` (vorher Sicherung). Bestehende Profilbilder bleiben freigegeben. Nur neue Bilder durchlaufen die Prüfung.

## Offene Punkte

- Eine automatische Bilderkennung über einen externen Dienst ist nicht eingebunden. Sie verursacht Kosten und erfordert einen Auftragsverarbeitungsvertrag. Bis dahin prüft ein Mensch jedes neue Bild.
- Auch die mitgelieferten Standard-Avatare (Bär, Fuchs, Luchs) werden als Upload gespeichert und landen deshalb in der Warteschlange.
- Bestehende Namen und Bilder vor diesem Stand werden nicht nachträglich gefiltert. Dafür bleiben Meldung und Moderation.
