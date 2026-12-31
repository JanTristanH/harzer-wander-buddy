# Privater BRouter-Dienst

Eigenes Image für die Fuß- und Autowege des Backends: BRouter 1.7.11, die Profile
`hiking-mountain` und `car-fast` sowie die Kartendaten `E5_N50` und `E10_N50`
(5–15° Ost, 50–55° Nord: Harz und Anfahrten von Göttingen, Kassel, Hannover,
Hamburg, Leipzig oder Berlin). Das Image ist rund 515 MB groß.

Ohne `BROUTER_URL` am Backend ist der Dienst nicht in Gebrauch.

## Lokal starten

```sh
docker build -t brouter deploy/brouter
docker run --rm -p 127.0.0.1:17777:8080 --memory 512m brouter
# Backend: BROUTER_URL=http://localhost:17777
```

## Einrichtung auf Cloud Run

Nur das Dienstkonto des Backends darf den Dienst aufrufen. Das Backend erkennt
`*.run.app` und schickt sein ID-Token mit. Platzhalter in Großbuchstaben ersetzen:

```sh
IMAGE=europe-west1-docker.pkg.dev/PROJEKT/REPOSITORY/brouter:$(date +%Y-%m-%d)
docker build --platform linux/amd64 -t "$IMAGE" deploy/brouter
docker push "$IMAGE"

gcloud run deploy brouter --project PROJEKT --image "$IMAGE" --region europe-west1 \
  --no-allow-unauthenticated --invoker-iam-check --service-account LEERES_DIENSTKONTO \
  --cpu 1 --memory 512Mi --concurrency 8 --min-instances 0 --max-instances 2 \
  --timeout 15 --cpu-boost
gcloud run services add-iam-policy-binding brouter --project PROJEKT --region europe-west1 \
  --member serviceAccount:DIENSTKONTO_DES_BACKENDS --role roles/run.invoker
```

Danach am Backend `BROUTER_URL` auf die `run.app`-Adresse des Dienstes setzen. Zum
Abschalten die Variable leeren.

`LEERES_DIENSTKONTO` braucht keine Rechte. Den Dienst nie öffentlich freigeben: Er
erhält Standorte und nimmt unter `/brouter/profile` eigene Profile an.

## Kartendaten aktualisieren

brouter.de baut die Dateien täglich neu und bietet keine festen Stände an. Der Stand
eines Images ist deshalb sein Bautag. Zum Aktualisieren, etwa zweimal im Jahr:

1. Image mit `docker build --no-cache` neu bauen und lokal eine Fuß- und eine
   Autostrecke prüfen.
2. Unter neuem Datum hochladen und mit `gcloud run deploy` wie oben bereitstellen.
3. Alte Images löschen und nur das vorherige zum Zurückwechseln behalten.

Gespeicherte Wege ändern sich dadurch nicht.

## Straßen mit zeitweiser Freigabe

Die Kartendaten enthalten keine `…:conditional`-Tags. Eine Zufahrt, die laut
OpenStreetMap tagsüber für Besucher frei ist (z. B. zur Einhornhöhle), sieht darin aus
wie eine Straße nur für Land- und Forstwirtschaft. `car-fast.patch` ergänzt das Profil
deshalb um die Option `use_restricted`: Sie öffnet asphaltierte `highway=service` mit
`motor_vehicle=agricultural` und Tempolimit, zu hohen Kosten. Forstwege bleiben zu.
Das Backend nutzt sie nur, wenn es sonst keine brauchbare Autoroute gibt. Ein Image
ohne die Option ignoriert den Parameter.

Prüfen: Eine Autofahrt mit `profile:use_restricted=1` von `10.3411,51.6553` nach
`10.40414,51.637681` ist rund 6,6 km lang, ohne die Option endet sie über 1 km vorher.

## Zeitlimits und Ausfall

- BRouter bricht eine Suche nach 10 Sekunden ab, das Backend wartet ebenso lange.
- Sind alle 16 Threads belegt, bricht BRouter nach 2 Sekunden die älteste Anfrage ab.
  Darum nimmt eine Instanz nur 8 Anfragen gleichzeitig an.
- Fehler und Abbrüche verhindern keine Tour. Das Backend fragt dann Google, nach drei
  Fehlern im selben Lauf nur noch Google. Ausnahme: Wege ab dem Standort eines Nutzers
  gibt es dann nur als Luftlinie, damit der Standort nicht an Google geht.
- Im Protokoll steht nur `POST /brouter`, keine Koordinaten.

## Messwerte

Gemessen in einer lokalen VM (Apple Silicon) mit 512 MB; Cloud Run ist langsamer.

| | 1 CPU | 2 CPU |
| --- | ---: | ---: |
| Start bis zur ersten Antwort | 0,3 s | – |
| Belegter Speicher | 130–171 MB | – |
| Fußweg, einzeln (Median) | 17–22 ms | – |
| Autofahrt im Harz, einzeln (Median) | 20 ms | – |
| 8 Fußwege gleichzeitig (Median / 95 %) | 103 / 210 ms | 52 / 113 ms |
| 8 Autofahrten gleichzeitig (Median / 95 %) | 185 / 560 ms | 84 / 241 ms |

Einzelne Anfahrten mit 1 CPU: Goslar 0,3 s, Göttingen 0,5–1,1 s, Hannover 1,1–1,9 s,
Leipzig 0,9–2,4 s, Hamburg 2,6–4,7 s, Berlin 3,6–6,4 s.
