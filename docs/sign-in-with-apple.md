# Anmeldung mit Apple (iOS)

Apple verlangt nach App Review Guideline 4.8 eine gleichwertige private
Login-Option, sobald eine iOS-App einen fremden Social Login wie Google anbietet.
Die App bietet deshalb auf iOS **Mit Apple anmelden/registrieren** an. Nutzer
können ihre E-Mail-Adresse über Apples private Relay-Adresse verbergen.

## Umfang im Code

- **Nativer Login nur auf iOS.** `expo-apple-authentication` öffnet den
  Systemdialog. Die App sendet das ID-Token mit einem Nonce an Supabase
  (`signInWithIdToken`, Provider `apple`). Es gibt keinen Browser-Flow und kein
  Client-Secret im Client. Android und Web blenden `apple` aus
  (`app/lib/apple-auth.ts`).
- **Anbieterliste.** `apple` muss wie `google` in
  `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS` stehen. `app.config.ts` bricht iOS-Builds
  der Profile `preview` und `production` ab, wenn ein anderer Social Login ohne
  `apple` konfiguriert ist. So bleibt TestFlight und Produktion konsistent.
- **Entitlement.** `ios.usesAppleSignIn` und das Config-Plugin
  `expo-apple-authentication` setzen `com.apple.developer.applesignin`. Die
  Änderung betrifft native Teile und erfordert einen neuen EAS-Build; ein
  OTA-Update genügt nicht.
- **Systembutton.** iOS zeigt Apples eigenen Button (`WHITE_OUTLINE`) neben dem
  nativen Google-Login: auf der Anmeldeseite (`SIGN_IN` bzw. `SIGN_UP`) und im
  Anmeldedialog der Tourenplanung (`CONTINUE`). Der grüne Primärbutton bleibt die
  einzige Primäraktion. Eine als Gast geplante Runde bleibt wie bei Google erhalten.
- **Name.** Apple liefert den Namen nur bei der ersten Anmeldung. Die App
  speichert ihn als `user_metadata.full_name` in Supabase und lädt erst danach das
  Profil. Relay-Adressen (`@privaterelay.appleid.com`) werden nie zum
  Anzeigenamen; ohne Namen heißt das Profil „Wanderbuddy“. Selbst gewählte Namen bleiben erhalten.
- **Kontolöschung mit Tokenwiderruf** (`backend/hwb/srv/apple-token-revocation.js`).
  Das Backend ermittelt die Apple-Verknüpfung selbst aus den aktuellen
  Supabase-Identitäten, nie aus Angaben des Clients.
  - *iOS:* Nach „Jetzt endgültig löschen“ bestätigt der Nutzer einmal seine Apple-ID. Die App
    sendet den frischen Autorisierungscode an
    `deleteMyAccount(appleAuthorizationCode)`. Das Backend tauscht ihn bei Apple,
    prüft das zurückgegebene ID-Token (Signatur über Apples JWKS, `iss`, `aud`)
    und vergleicht dessen `sub` mit der Apple-Identität des Kontos. Bei
    Abweichung bricht es vor Widerruf und Löschung ab (403). Danach widerruft es
    das Token und löscht die Daten. Apple-Tokens werden nicht gespeichert.
  - *Android/Web:* Es gibt keinen Code. Die Daten werden trotzdem gelöscht
    (Recht auf Löschung). Die App zeigt vorher die Anleitung zum manuellen
    Widerruf (iPhone: Einstellungen → Apple-ID → Mit Apple anmelden, oder
    account.apple.com), die Antwort wiederholt sie, und das Backend protokolliert
    den Fall (TN3194).
  - *Fehlende Backend-Konfiguration* bei einem Apple-Konto ist ein
    Betreiberfehler: Die Löschung wird mit 503 abgelehnt und protokolliert.
  - *Fehler bei Apple:* 502, das Konto bleibt bestehen; beim nächsten Versuch
    fordert die App einen neuen Code an. Bricht der Nutzer den Apple-Dialog ab,
    wird nichts gelöscht.

## Bestandskonten und erneute Anmeldung

- Erste Anmeldung mit Apple erzeugt ein neues Supabase-Konto mit der gewählten
  (ggf. privaten Relay-)Adresse. Weitere Anmeldungen mit derselben Apple-ID
  führen zum selben Konto.
- Teilt der Nutzer seine echte, bestätigte E-Mail-Adresse und existiert dazu
  bereits ein Supabase-Konto, verknüpft Supabase die Identitäten automatisch.
- Mit privater Relay-Adresse entsteht ein eigenes Konto. Ein bestehendes Google-
  oder E-Mail-Konto bleibt erreichbar, wird aber nicht übernommen.
- Die Übernahme alter Auth0-Profile greift nur bei übereinstimmender bestätigter
  E-Mail-Adresse, also nicht bei Relay-Adressen.

## Manuelle Einrichtung (keine Secrets im Repo)

1. **Apple Developer → Identifiers:** Für die App-ID
   `de.nordpfadsolutions.harzerwanderbuddy` die Capability *Sign in with Apple*
   aktivieren (Primary App ID). EAS aktualisiert das Provisioning Profile beim
   nächsten Build; sonst Credentials mit `eas credentials` neu erzeugen.
2. **Apple Developer → Keys:** Einen Key mit *Sign in with Apple* für diese
   App-ID anlegen. Key-ID, Team-ID und die `.p8`-Datei sicher ablegen.
3. **Apple Developer → Sign in with Apple for Email Communication:** Die
   Absenderdomain bzw. -adresse der Supabase-Auth-Mails registrieren
   (SPF/DKIM), damit Mails an `@privaterelay.appleid.com` zugestellt werden.
4. **Supabase → Authentication → Providers → Apple:** Provider aktivieren und
   unter *Client IDs* die Bundle-ID `de.nordpfadsolutions.harzerwanderbuddy`
   eintragen. Für den nativen Flow ist kein Secret-Key nötig. In jedem
   Supabase-Projekt (Staging, Produktion) einzeln einrichten.
5. **EAS-Umgebungen `preview` und `production`:**
   `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS=google,apple` setzen
   (`eas env:update`). Danach neuen iOS-Build für TestFlight erstellen.
6. **Backend (Cloud Run Secrets/Umgebung):** `APPLE_SIGN_IN_TEAM_ID`,
   `APPLE_SIGN_IN_KEY_ID`, `APPLE_SIGN_IN_PRIVATE_KEY` (PEM, Zeilenumbrüche als
   `\n` erlaubt) und optional `APPLE_SIGN_IN_CLIENT_ID` setzen. Ohne diese Werte
   lehnt das Backend die Löschung von Konten mit Apple-Anmeldung ab.

7. **Google Cloud → Clients:** OAuth-Clients für iOS sind an die Bundle-ID
   gebunden. Für `de.nordpfadsolutions.harzerwanderbuddy` einen iOS-Client anlegen
   und dessen ID in `app/app.json` als `GIDClientID` sowie umgekehrt
   (`com.googleusercontent.apps.…`) als `ios.scheme` eintragen. Seit 28.12.2026
   erledigt (Client „HWB iOS (nordpfadsolutions)“).

## Abnahme auf TestFlight

- Erstregistrierung mit *E-Mail verbergen* und mit geteilter Adresse.
- Abmelden und erneut mit Apple anmelden: dasselbe Konto mit Daten.
- Bestehendes Google-Konto weiterhin anmeldbar.
- Kontolöschung: Apple-ID-Bestätigung erscheint, Löschung gelingt, in den
  iOS-Einstellungen unter *Mit Apple anmelden* ist die App danach entfernt.
