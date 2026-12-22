# Fotogalerie der Stempelstellen

Eine Stempelstelle kann mehrere eigene Fotos mit optionalem Bildtext (Markdown) haben. Auf der Detailseite wischt man auf dem Titelbild durch die eigenen Fotos; ein Tipp öffnet das gewählte Foto in der Vollansicht. Fotos benachbarter Stempelstellen erscheinen nur dort, nach den eigenen, mit eigener Kennzeichnung und eigener Zählung.

## Datenmodell

- Das **Titelbild** bleibt in `Stampboxes.heroImageUrl` und `imageCaption`. Listen, Karte, Touren, geteilte Links und ältere App-Versionen lesen es unverändert. `image` bleibt der bisherige Ersatz, wenn `heroImageUrl` leer ist.
- **Weitere Fotos** stehen in `StampPhotos` (`stamp`, `position`, `url`, `caption`), erreichbar über die Komposition `Stampboxes.photos`. `position` beginnt bei 1 und zählt ohne Titelbild.
- Das Titelbild ist damit nur einmal gespeichert. Eine ältere Admin-App kann es ändern, ohne die weiteren Fotos zu verlieren. Beim Löschen einer Stempelstelle werden ihre Fotos mitgelöscht.

## API und Rechte

| Zugriff | Wer | Verhalten |
| --- | --- | --- |
| `GET /odata/v4/public/StampPhotos` | alle | `$filter=stamp_ID eq …&$orderby=position` |
| `GET /odata/v4/api/StampPhotos` | angemeldet | wie oben |
| `PATCH`/`POST /odata/v4/api/Stampboxes` mit `photos` | Admin | ersetzt die weiteren Fotos vollständig in der gesendeten Reihenfolge |

`StampPhotos` selbst ist auch für Admins schreibgeschützt, damit Prüfung und Reihenfolge nicht umgangen werden. Ohne `photos` in der Anfrage bleibt die Galerie unverändert. Ein Titelbildwechsel sendet `heroImageUrl`, `imageCaption` und `photos` gemeinsam und wird als Ganzes gespeichert oder abgelehnt.

Der Server (`srv/stamp-photos.js`) verlangt öffentliche `https://`-URLs, höchstens 2048 Zeichen je URL und Bildtext, höchstens 20 Fotos einschließlich Titelbild, keine Wiederholungen und ein Titelbild, sobald es weitere Fotos gibt. Hochgeladene Anhänge (`/Attachments/…/content`) sind nur für ihre Eigentümer lesbar und werden deshalb abgelehnt. Bereits gespeicherte Werte bleiben gültig. Speichern zwei Admins nacheinander, gilt der letzte Stand; der Editor lädt vor dem Bearbeiten den aktuellen Stand.

## Einführung

1. Backend deployen. Das reguläre CAP-Deployment (`DEPLOY_ON_START` bzw. `npm run deploy:postgres`) legt die Tabelle `hwb_db_StampPhotos` und die Views `api_StampPhotos` und `public_StampPhotos` an. Bestehende Zeilen werden nicht verändert; eine Datenmigration ist nicht nötig, vorhandene Titelbilder erscheinen als erstes und zunächst einziges Foto.
2. Rechte der neuen Tabelle prüfen: Sie enthält nur öffentliche Kataloginhalte, soll wie alle CAP-Tabellen aber nicht über die Supabase-Data-API beschreibbar sein. Ablauf und Vorbehalte in [data-api-access-review.md](data-api-access-review.md).
3. App veröffentlichen. Trifft eine neue App auf ein älteres Backend, zeigt sie nur das Titelbild und der Editor bietet keine weiteren Fotos an.
4. Fotos je Stempelstelle in der App unter Admin → Stempelstelle bearbeiten → **Fotos** pflegen, mit Bildnachweis im Bildtext.

**Zurückrollen:** Das ältere Backend läuft mit der erweiterten Datenbank, sein Start-Deployment bricht aber mit „Dropping elements is not supported“ ab. Deshalb die ältere Version mit `DEPLOY_ON_START=false` starten. Die Fotos bleiben erhalten und sind nach dem erneuten Update wieder sichtbar.

Der CSV-Export enthält `StampPhotos`. Der statische Katalog der Website enthält weiterhin nur das Titelbild.

## Lokal ausprobieren

```sh
cd backend/hwb
PORT=4004 HWB_UI_BASIC_AUTH=1 node ../../scripts/ui-audit/seed-memory-backend.cjs
# zweites Terminal, Projektroot
npm run dev:basic:web --prefix app
```

Das Backend läuft im Arbeitsspeicher. Stempel 1 hat vier Fotos, Stempel 2 ein einzelnes, Stempel 3 nur das alte Feld `image`, die übrigen keines. Die Motive sind Platzhalter von anderen Stempelstellen. Der Admin-Editor steht nur in der nativen App zur Verfügung.
