# Deutsche Kontomails (Supabase Auth)

Stand: 17. Dezember 2026. Die Mails zu Registrierung und Passwort-Reset waren im
APK-Test englisch ([TODO](todos/apk-test-2026-12-17/TODO.md)). Dieses Dokument
belegt den Versandweg, enthält die deutschen Vorlagen und beschreibt die
Betreiberschritte, die sich nicht im Repository erledigen lassen.

## Versandweg (aus dem Code belegt)

| Auslöser | Code | Versender |
| --- | --- | --- |
| Registrierung | `signUp` mit `emailRedirectTo` in `app/lib/auth.tsx` | Supabase Auth, Vorlage „Confirm sign up“ |
| „Passwort vergessen?“ | `resetPasswordForEmail` mit `redirectTo` in `app/lib/auth.tsx` | Supabase Auth, Vorlage „Reset password“ |

Weder die App noch das CAP-Backend (`backend/hwb/srv`) versenden Kontomails. Das
Backend verschickt ausschließlich [Moderationsentscheidungen](content-moderation.md#entscheidungen-per-e-mail). Die Texte stammen deshalb aus den
Vorlagen im Supabase-Projekt. Ohne Änderung dort kommen die englischen
Supabase-Standardtexte an. Die App selbst bietet keine Sprachwahl; sie ist
durchgehend deutsch. Die Vorlagen sind daher einsprachig deutsch und brauchen
weder `user_metadata` noch eine Locale-Weitergabe.

## Vorlagen im Repository

Verzeichnis [`backend/hwb/auth-mail/`](../backend/hwb/auth-mail/):

| Datei | Supabase-Vorlage | Genutzt von der App |
| --- | --- | --- |
| `confirmation.html` | Confirm sign up | ja (Registrierung) |
| `recovery.html` | Reset password | ja (Passwort vergessen) |
| `email_change.html` | Change email address | nein, vorsorglich |
| `invite.html` | Invite user | nein, vorsorglich |
| `magic_link.html` | Magic link | nein, vorsorglich |
| `reauthentication.html` | Reauthentication | nein, vorsorglich |
| `password_changed_notification.html`, `email_changed_notification.html`, `identity_linked_notification.html`, `identity_unlinked_notification.html` | Sicherheitsbenachrichtigungen | nur, wenn im Projekt aktiviert |

Betreffzeilen stehen in `subjects.json`. Die Telefon- und MFA-Benachrichtigungen
fehlen bewusst, weil die App weder Telefon noch MFA nutzt.

Sicherheitsregeln, die `backend/hwb/test/auth-mail-templates.test.js` erzwingt:

- Der einzige Link in Link-Mails ist `{{ .ConfirmationURL }}`; er wird zusätzlich
  als Klartext ausgegeben. Keine festen URLs, kein `http://`, keine Bilder,
  Skripte, Formulare, Tracking oder `{{ .SiteURL }}`/`{{ .RedirectTo }}`/`{{ .Data }}`.
- Es kommen nur dokumentierte Platzhalter vor (`.ConfirmationURL`, `.Token`,
  `.Email`, `.NewEmail`, `.OldEmail`, `.Provider`), die pro Vorlage passen.
- Keine englischen Standardtexte, deutsche Du-Anrede wie in der App.
- Der Hinweis „auf dem Gerät öffnen“ entspricht der PKCE-Anforderung
  ([Migrations-Runbook](supabase-auth-migration.md)).

## Betreiberschritte (nicht im Repository erledigt)

Nichts davon wurde ausgeführt; es wurde keine Mail versendet und das
Supabase-Projekt nicht verändert.

1. **Voraussetzung prüfen.** Laut [Supabase-Dokumentation](https://supabase.com/docs/guides/auth/auth-email-templates)
   können Free-Projekte, die ab dem 3. Juni 2026 erstellt wurden, Vorlagen
   nicht ändern, solange der eingebaute Mailversand genutzt wird (API-Fehler
   `entitlement_required`). Dann zuerst Custom SMTP einrichten (offener Punkt im
   [Migrations-Runbook](supabase-auth-migration.md)) oder den Tarif wechseln.
   Ob das Projekt davon betroffen ist, ist im Repository nicht belegt.
2. **Vorlagen einspielen**, entweder
   - im Dashboard unter Authentication → Email Templates: Betreff aus
     `subjects.json` und HTML aus der jeweiligen Datei einfügen, oder
   - per Management API (Token mit Rechten für das Projekt, Zielprojekt
     explizit wählen, erst in Staging):
     ```bash
     cd backend/hwb
     node util/buildAuthMailConfig.js > /tmp/auth-mail.json   # nur lokal, sendet nichts
     curl -X PATCH "https://api.supabase.com/v1/projects/$PROJECT_REF/config/auth" \
       -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
       -H "Content-Type: application/json" --data @/tmp/auth-mail.json
     ```
     Das Skript schaltet keine Sicherheitsbenachrichtigungen ein. Diese bei Bedarf
     über `mailer_notifications_*_enabled` gesondert aktivieren.
3. **Absender und Zustellung:** Versanddienst ist seit Dezember 2026 Resend. Absendername „Harzer Wanderbuddy“, verifizierte
   Absenderadresse und SPF/DKIM/DMARC einrichten. Öffnungs- und Klick-Tracking beim Maildienst ausgeschaltet lassen
   (umgeschriebene Links funktionieren nicht). Nicht im Repository belegt.
4. **Redirects:** Site URL und Redirect-Allowlist wie im Migrations-Runbook.
   Die App übergibt weiterhin `emailRedirectTo`/`redirectTo`; Links, die nicht in
   der Allowlist stehen, fallen auf die Site URL zurück.
5. **Abnahme mit Testkonto (Staging):** Registrierung und „Passwort vergessen?“
   auslösen, Betreff, Text, Umlaute und Link im Postfach prüfen, Link auf dem
   anfragenden Gerät öffnen. Keine echten Nutzer verwenden.

## Bekannte Grenze

Manche Mailanbieter öffnen Links vorab (z. B. Safe Links) und verbrauchen den
Einmal-Link; Nutzer sehen dann „Token has expired or is invalid“. Supabase
empfiehlt dafür eine eigene Bestätigungsseite oder einen OTP-Code. Das ist hier
nicht umgesetzt, weil die App keine solche Route besitzt; die Vorlagen verwenden
deshalb den Standardlink `{{ .ConfirmationURL }}`. Bei gehäuften Fehlern
nachziehen.

## Prüfung

```bash
cd backend/hwb && node --test test/auth-mail-templates.test.js
```
