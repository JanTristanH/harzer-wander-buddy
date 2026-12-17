# Fehlendes SSO in der Android-Preview-APK 2.2.0

Diagnose zu Punkt „Fehlendes SSO auf Mobilgeräten prüfen“ aus der [Testliste](TODO.md), Stand 17.12.2026.

## Ergebnis

Die getestete APK wurde gebaut, bevor die EAS-Umgebung `preview` die Variable `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS` enthielt. Deshalb ist die Providerliste in der APK leer, und die Anmeldeansicht blendet den Abschnitt „Mit Social Account anmelden“ aus. Code und Repo-Konfiguration sind korrekt. Ein aktueller Build mit der Umgebung `preview` enthält `google`.

Abhilfe ist ein neuer nativer Android-Build mit dem Profil `preview`. Ein OTA-Update erreicht die installierte APK nicht, weil der Providerwert in den Runtime-Fingerprint eingeht (siehe unten).

## Belege

| Prüfung | Befund |
| --- | --- |
| `assets/app.config` der APK `harzer-wander-buddy-preview.2.2.0.apk` | `extra.supabaseOAuthProviders` ist leer. Backend-URL, Supabase-URL und Publishable-Key sind gesetzt. |
| APK-Metadaten | `versionCode` 5, Datei vom 16.12.2026, 21:59. Das Plugin `with-android-preview` aus #212 fehlt, der Build stammt also aus der Zeit vor #212. |
| `eas env:list` (Zeiten laut CLI-Anzeige) | `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS=google` (Sichtbarkeit `PUBLIC`) existiert in `production` seit 16.12., 07:22, in `preview` erst seit 17.12., 07:23. Supabase-URL und Publishable-Key sind in `preview` seit 16.12., 08:47 gesetzt. Das erklärt, warum die APK Supabase-Werte, aber keine Provider enthält. |
| Supabase-Projekt der APK | Dasselbe Projekt wie in `preview` und `production` (Vergleich per Hash, ohne Klartext). `GET /auth/v1/settings` meldet `email` und `google` als aktiv. |
| Aktuelle Build-Konfiguration | `npx expo config --type public` unter `eas env:exec preview` bzw. `production` liefert `supabaseOAuthProviders = 'google'`. Ohne EAS-Umgebung bleibt der Wert wie in `app.json` und `sample.env` leer. |
| Runtime-Fingerprint | APK: `67e9c39c…`. Aktueller `develop` mit `preview`-Umgebung: `c246f8f3…`. Derselbe Stand mit leerem Providerwert ergibt einen anderen Fingerprint als mit `google`. Eine Änderung an öffentlichen EAS-Werten erzeugt also eine neue Runtime. |

Der Weg im Code: `app.config.ts` übernimmt `EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS` beim Build nach `extra.supabaseOAuthProviders`. `lib/config.ts` liest zur Laufzeit zuerst den beim Bundling eingesetzten `process.env`-Wert und sonst `extra`. `app/login.tsx` zeigt nur Provider aus dieser Liste an. Der Test `embeds social providers only from the build environment` in `app/__tests__/app-config.test.ts` sichert diesen Vertrag ab.

## Reproduzierbare Prüfung

Alle Befehle geben keine Schlüssel aus. Sie laufen im Ordner `app/` mit installierten Abhängigkeiten und angemeldetem EAS-CLI.

Providerliste einer APK lesen:

```bash
unzip -p harzer-wander-buddy-preview.<version>.apk assets/app.config \
  | python3 -I -c "import json,sys; print(repr(json.load(sys.stdin)['extra'].get('supabaseOAuthProviders')))"
```

Wert in der EAS-Umgebung vor dem Build prüfen:

```bash
npx eas env:list --environment preview --format long --include-sensitive \
  | grep -A1 EXPO_PUBLIC_SUPABASE_OAUTH_PROVIDERS
```

Aufgelöste Build-Konfiguration für Android-Preview prüfen. Erwartet wird `'google'`:

```bash
npx eas env:exec preview \
  "EAS_BUILD_PROFILE=preview EAS_BUILD_PLATFORM=android HWB_ANDROID_PREVIEW=1 npx expo config --type public --json" \
  | python3 -I -c "import json,sys; r=sys.stdin.read(); print(repr(json.loads(r[r.index('{'):])['extra']['supabaseOAuthProviders']))"
```

Prüfen, ob ein OTA-Update eine installierte APK erreichen kann. Die beiden Werte müssen übereinstimmen:

```bash
unzip -p harzer-wander-buddy-preview.<version>.apk assets/fingerprint; echo
npx eas env:exec preview "HWB_ANDROID_PREVIEW=1 npx expo-updates fingerprint:generate --platform android" \
  | python3 -I -c "import json,sys; r=sys.stdin.read(); print(json.loads(r[r.index('{'):])['hash'])"
```

## Offen und nicht geprüft

- Ob die Google-Anmeldung in einer neuen APK vollständig durchläuft, also Google-Client in Supabase, Redirect-Allowlist für `harzerwanderbuddyapp://auth/callback` und Rückkehr in die App. Dafür sind Dashboard-Einsicht und ein Gerätetest nötig. Beides gehörte nicht zu dieser Prüfung.
- Ob weitere Anbieter (etwa Apple) gewünscht sind. Konfiguriert und in Supabase aktiv ist nur `google`. Weitere Anbieter wurden bewusst nicht aktiviert.
