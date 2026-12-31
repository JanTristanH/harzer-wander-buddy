# Rücksprung in die App über die Webadresse

Nach einer Anmeldung im Browser und aus E-Mail-Links kehrt die veröffentlichte App über
`https://app.harzer-wander-buddy.de/auth/callback` zurück (iOS: Universal Links, Android: App Links).
Nur dieser eine Pfad gehört der App. Alle anderen Adressen, auch die Web-App unter
`/app/rnweb`, öffnen sich weiter im Browser.

| Teil | Ort |
| --- | --- |
| Freigabedateien `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` und Ersatzseite `/auth/callback` | `backend/hwb/srv/app-links.js` |
| Domain und Pfad in der App | `app/app.json` (`associatedDomains`, `intentFilters`) |
| Auswahl der Rücksprungadresse | `app/lib/auth-redirect.ts` |

## Welche Adresse gilt wann?

| Fall | Rücksprung |
| --- | --- |
| App mit Produktionsbackend, Android und iOS ab 17.4 | Webadresse |
| App mit Produktionsbackend, iOS vor 17.4 | Browser-Anmeldung über `harzerwanderbuddyapp://auth/callback`, E-Mail-Links über die Webadresse |
| Entwicklung und Vorschau mit anderem Backend | `harzerwanderbuddyapp://auth/callback` |
| Web-App | `<Adresse>/app/rnweb/auth/callback`, unverändert |

Die App nimmt immer beide Adressen an. Hat das Handy die Domain noch nicht bestätigt, gibt es zwei Auswege:

- **iOS, Anmeldung im Browser:** iOS lehnt den Start sofort ab, die App wiederholt ihn mit dem eigenen Schema.
- **Android und E-Mail-Links:** Es öffnet sich die Ersatzseite `/auth/callback` mit dem Knopf „App öffnen“.

## Reihenfolge der Einrichtung

1. **Backend veröffentlichen** und prüfen. Beide Adressen müssen mit 200, `application/json` und ohne Weiterleitung antworten:

   ```bash
   curl -i https://app.harzer-wander-buddy.de/.well-known/apple-app-site-association
   curl -i https://app.harzer-wander-buddy.de/.well-known/assetlinks.json
   ```

2. **Supabase:** Produktionsprojekt → *Authentication* → *URL Configuration* → *Redirect URLs* → *Add URL*,
   genau diesen Wert eintragen und speichern:

   ```text
   https://app.harzer-wander-buddy.de/auth/callback
   ```

   `harzerwanderbuddyapp://auth/callback` und die Web-Adresse stehen lassen.
3. **Apple Developer → Identifiers** → `de.nordpfadsolutions.harzerwanderbuddy` → *Associated Domains* einschalten.
   Dafür ist eine Anmeldung bei Apple nötig, der CI-Build schaltet sie nicht selbst ein. Das bisherige Store-Profil wird
   dadurch ungültig. Der nächste CI-Build erneuert es mit dem bei EAS hinterlegten App-Store-Connect-Schlüssel.
   Klappt das nicht: `npx eas-cli@latest credentials --platform ios`, Profil `production`.
4. **Neue Builds** für iOS und Android erstellen. Ein OTA-Update reicht nicht.

Apple liest die Datei über ein eigenes CDN, das neue Dateien innerhalb von 24 Stunden abholt. Deshalb erst das Backend
veröffentlichen und den App-Build danach verteilen.

### Wenn der Supabase-Eintrag fehlt

Supabase leitet dann auf die *Site URL* statt in die App. Liegt die Site URL selbst auf
`app.harzer-wander-buddy.de`, erlaubt Supabase den Rücksprung auch ohne Eintrag. Andernfalls gilt:

- Anmeldung im Browser und „Passwort vergessen?“ enden auf der Webseite, die App bleibt abgemeldet.
- Eine Registrierung wird trotzdem bestätigt. Danach klappt die Anmeldung mit E-Mail und Passwort.
- Anmeldung mit Passwort sowie die nativen Anmeldungen mit Google und Apple sind nicht betroffen.

## Android-Zertifikate

`assetlinks.json` enthält die drei Zertifikate der Play-Signatur (Play Console → App-Integrität) und den
Upload-Schlüssel für direkt installierte EAS-Builds. Ändert sich ein Zertifikat, muss es hier ergänzt werden.

## Prüfen auf dem Gerät

- Android: `adb shell pm get-app-links de.nordpfadsolutions.harzerwanderbuddy` muss `verified` zeigen.
- iOS: Den Link `https://app.harzer-wander-buddy.de/auth/callback` in Notizen antippen. Die App muss sich öffnen.
