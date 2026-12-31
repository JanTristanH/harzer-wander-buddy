# iPhone- und iPad-Bilder aktualisieren

## Nur Text oder Buddy ändern

Öffne [layout.json](layout.json). Die fünf Einträge entsprechen der Reihenfolge im Store. Ändere die zwei Zeilen unter `headline` oder setze für `buddy` den Dateinamen eines transparenten PNGs aus dem [Buddy-Ordner](../../app/assets/images/buddy/). Neue Illustrationen dort mit freigegebenen Nutzungsrechten ablegen. Der Generator skaliert sie proportional. Die Beschreibung und die Suchbegriffe stehen separat in der [README](README.md).

Starte im Projektordner auf macOS mit Python 3.12 und der Systemschrift Georgia Bold. Für die erste Einrichtung genügen die ersten beiden Befehle. Bei späteren Änderungen reicht der dritte.

```bash
python3.12 -m venv /tmp/hwb-listing
/tmp/hwb-listing/bin/python -m pip install Pillow==13.0.0
/tmp/hwb-listing/bin/python docs/app-store/render.py
```

Der letzte Befehl überschreibt die fünf fertigen iPhone-Bilder in [de-DE](de-DE/) und die fünf iPad-Bilder in [de-DE/ipad](de-DE/ipad/). Die Originalaufnahmen für [iPhone](ios/) und [iPad](ipad/) bleiben unverändert. Wer nur das Layout anpasst, kann die folgenden Aufnahmeschritte überspringen.

## Frische Aufnahmen aus dem Simulator

### 1. Testdaten bereitstellen

Verwende einen frischen Checkout des gewünschten App-Stands. Notiere den Commit mit `git rev-parse HEAD`. Für die Aufnahmen brauchst du Xcode mit einem iPhone-Simulator, CocoaPods, Node.js und npm. Das folgende Beispiel verwendet das lokale Basic-Profil und eine neue temporäre Datenbank. Das Deploy-Skript benennt den CSV-Ordner während des Imports kurz um. Lass es zu Ende laufen.

Im ersten Terminal ab Projektwurzel:

```bash
cd backend/hwb
npm ci
export CDS_REQUIRES_DB_CREDENTIALS_URL="$(mktemp -d)/listing.sqlite"
CDS_ENV=dev-basic NODE_ENV=development npm run deploy:sqlite
CDS_ENV=dev-basic node util/seedPreviewBadges.js
sqlite3 "$CDS_REQUIRES_DB_CREDENTIALS_URL" <<'SQL'
UPDATE hwb_db_ExternalUsers SET name='Lena', nickname='Lena' WHERE ID='user1@hwb.de';
INSERT INTO hwb_db_ExternalUsers (ID, email, name, nickname, onboardingCompleted)
VALUES ('user2@hwb.de', 'user2@hwb.de', 'Tom', 'Tom', 1);
INSERT INTO hwb_db_Stampings (ID, stamp_ID, visitedAt, createdAt, createdBy)
SELECT 'f303700a-816c-4a2d-b11f-0bd05103b' || substr('000' || row_number() OVER (ORDER BY stamp_ID), -3),
       stamp_ID, visitedAt, createdAt, 'user2@hwb.de'
FROM hwb_db_Stampings WHERE createdBy='admin@hwb.de';
INSERT INTO hwb_db_Friendships (ID, fromUser_ID, toUser_ID, status, createdBy)
VALUES ('f303700a-816c-4a2d-b11f-0bd05103a000', 'user1@hwb.de', 'user2@hwb.de', 'accepted', 'user1@hwb.de'),
       ('f303700a-816c-4a2d-b11f-0bd05103a001', 'user2@hwb.de', 'user1@hwb.de', 'accepted', 'user2@hwb.de');
SQL
PORT=4098 ./node_modules/.bin/cds serve --profile dev-basic
```

Prüfe im Startprotokoll den temporären SQLite-Pfad und `srv/basic-auth.js`. Lass den Server bis zum Ende der Aufnahmen laufen. Verwende nur die lokalen Testdaten. Die Demo-Freundschaft und die Besuche gehören nicht in die Produktivdatenbank.

### 2. Den gewählten App-Stand bauen

Verwende für die Demo eine eigene iOS-Bundle-ID. Das Android-Paket ist davon unabhängig. Die folgenden Änderungen betreffen nur das von Expo generierte, ignorierte Verzeichnis `app/ios/` im frischen Checkout. Verwende diesen Checkout ausschließlich für Simulator-Aufnahmen. Der Build wird ad hoc signiert. Ohne Signatur scheitert die Anmeldung am Schlüsselbund. Expo-Updates bleiben für die Aufnahme ausgeschaltet.

Im zweiten Terminal ab Projektwurzel die Geräte-ID des geöffneten Simulators einsetzen. In T3 Code findest du sie über `device_list`, in Xcode unter „Devices and Simulators“. Die Umgebungsvariablen müssen beim **Build** gesetzt sein. Ein Neustart eines alten Release-Builds lädt keine Änderungen aus dem Checkout.

```bash
cd app
npm ci
export EXPO_PUBLIC_AUTH_MODE=basic EXPO_PUBLIC_BACKEND_URL=http://localhost:4098
export DEVICE_ID="HIER-DIE-GERAETE-ID-EINSETZEN"
export BUILD_DIR="$(mktemp -d)"
npx expo prebuild --platform ios --no-install
(cd ios && pod install)
BUNDLE=de.nordpfadsolutions.harzerwanderbuddy.listing
sed -i '' -E 's/(PRODUCT_BUNDLE_IDENTIFIER = "?de\.nordpfadsolutions\.harzerwanderbuddy)("?;)/\1.listing\2/' ios/HarzerWanderbuddy.xcodeproj/project.pbxproj
plutil -replace CFBundleDisplayName -string "Buddy Listing" ios/HarzerWanderbuddy/Info.plist
plutil -replace EXUpdatesEnabled -bool NO ios/HarzerWanderbuddy/Supporting/Expo.plist
xcodebuild -workspace ios/HarzerWanderbuddy.xcworkspace \
  -scheme HarzerWanderbuddy -configuration Release -sdk iphonesimulator \
  -destination "id=$DEVICE_ID" -derivedDataPath "$BUILD_DIR" \
  CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=NO build
APP="$BUILD_DIR/Build/Products/Release-iphonesimulator/HarzerWanderbuddy.app"
plutil -extract CFBundleIdentifier raw "$APP/Info.plist"
```

### 3. Aufnahmen sichern

Prüfe, dass die ausgegebene ID mit `$BUNDLE` übereinstimmt. Ziehe die erzeugte App auf den geöffneten Simulator und öffne „Buddy Listing“. Wähle „Ohne Konto stöbern“ und dann „Freunde“. Melde dich über „Anmelden“ mit dem lokalen Testkonto aus [AGENTS.md](../../AGENTS.md) an. Öffne die gewünschte Ansicht und warte, bis Bilder, Karten und Animationen fertig sind. Mit ⌘S im Simulator speicherst du einen Screenshot. Benenne die Datei gemäß der [Motivtabelle](README.md#bildfolge-für-iphone) um und ersetze die entsprechende PNG in `docs/app-store/ios/`.

In T3 Code stattdessen `device_list` und `device_open` verwenden. Setze `AD` auf den von `device_open` für diese Sitzung ausgegebenen absoluten Pfad zu `agent-device`. Beispiel für das erste Bild, noch im Ordner `app/`:

```bash
"$AD" install "$BUNDLE" "$APP"
"$AD" open "$BUNDLE" --relaunch
# Nach Anmeldung und Navigation zur gewünschten Ansicht
"$AD" screenshot "$PWD/../docs/app-store/ios/01.png" --pixel-density 3 --normalize-status-bar
```

### 4. Ausschnitte setzen und prüfen

Für Motiv 01 brauchst du zwei Bilder derselben Tour. Der Eintrag `detail` benennt die zweite Aufnahme für den Ausschnitt. Bei den übrigen Motiven kommt der Ausschnitt aus dem Hauptbild. `radius` legt bei Bedarf den Eckenradius in Ausgabepixeln fest.

Öffne die Aufnahme in Vorschau und wähle den Bereich der hervorzuhebenden Karte rechteckig aus. Die vier Werte für `crop` sind links, oben, rechts und unten **in Pixeln der Originaldatei**, gemessen von links oben. Aus Position und Größe werden also `[x, y, x + Breite, y + Höhe]`. Die Karte soll nur vollständige Texte und Symbole enthalten.

- `card` setzt Breite und vertikalen Mittelpunkt der Vergrößerung in Pixeln des fertigen 1320 × 2868 großen Motivs. Horizontal steht sie mittig. Verschiebe sie so, dass sie den gleichen Inhalt im Telefon überdeckt.
- `angle` dreht das Telefon in Grad. Positive Werte drehen nach links.
- Die Farben und die durchgehende Landschaft sind in [render.py](render.py) definiert. Bei einer neuen Reihenfolge auch die Nummern der Originale und die Tabelle anpassen.

Erzeuge die Bilder erneut. Prüfe alle fünf nebeneinander und einzeln bei voller Größe. Sind Überschrift, App-Texte und Kartenhinweise lesbar? Sind alle Demodaten plausibel und frei von echten Profilen, E-Mail-Adressen oder privaten Notizen? Zeigt jedes Bild eine Funktion des einzureichenden Builds?

Aktualisiere App-Version, Commit und Gerät in der README. Nimm die geänderten Originale, das Layout und die fertigen Motive zusammen in den PR auf. In App Store Connect gehören nur die fünf PNGs aus `de-DE/` in der angegebenen Reihenfolge. Beende danach den lokalen Server mit Strg+C.
