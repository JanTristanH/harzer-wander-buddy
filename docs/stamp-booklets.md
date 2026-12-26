# Mehrere Stempelhefte

Wer mehr als ein Stempelheft führt, legt im Profil unter „Stempel“ → „Meine Hefte“ weitere an. Genau eines ist das **Primärheft**. Nicht zu verwechseln mit den Themenheften (`ThemeCollections`), einem gemeinsamen Katalog.

Mehrere Hefte sind **optional**: Mit nur einem Heft fragt die App beim Stempeln nichts, zeigt keine Heftrollen und bietet weitere Hefte nur zurückhaltend an: als letzten, als optional markierten Eintrag im Profil, als letzte Zeile der Gruppenauswahl und, solange es nur ein Heft gibt, als Karte unter der Freundesliste. Das Onboarding erwähnt sie nicht.

## Was welches Heft bestimmt

| Bereich | Quelle |
| --- | --- |
| Karte, Stempelliste, Profil, Besuchszähler, Touren, Themenhefte | eigenes Primärheft |
| Stempelvergleich, Freundesliste | Primärheft jeder Person |
| Wandergruppe: Fortschritt, Tourenplanung, Gruppenstempel | Primärheft jeder Person, dazu jedes ausgewählte weitere Heft |
| Abzeichen | jedes Heft für sich; einmal verdient bleibt verdient, solange das Heft existiert |
| Heftansicht | das geöffnete Heft |

Freunde sehen Name und Fortschritt aller Hefte und welche Stempel darin vorhanden sind oder fehlen. Besuche mit Datum sehen sie nur aus dem Primärheft. Heftnamen werden wie Tournamen moderiert.

## Weitere Hefte in der Wandergruppe

Unter „Gruppe“ lassen sich neben Freunden auch eigene weitere Hefte und die von Freunden auswählen, etwa das Heft für den Hund. Jedes zählt wie ein eigenes Gruppenmitglied; du selbst bist immer mit deinem Primärheft dabei.

- In allen Gruppenlisten (`groupFilterStampings`, `sGroupUserIds`, `stampedUserIds`) steht ein Heft als `booklet:<ID>` neben den Nutzer-IDs. Personen bleiben Nutzer-IDs. Ein so genanntes Primärheft zählt als seine Person, damit niemand doppelt zählt.
- Ein Heft ist genau dann sichtbar, wenn seine Besitzerin oder sein Besitzer es ist (gegenseitige Freundschaft, nicht blockiert).
- In eigene Hefte darf man immer stempeln, in Hefte von Freunden mit deren Stempelberechtigung.
- Ein in der Gruppenauswahl angelegtes Heft ist dort gleich ausgewählt; die übrige Auswahl bleibt erhalten. Es kann dort nicht Primärheft werden.
- Die Auswahl liefert `getGroupBooklets()`; die App lädt sie erst beim Öffnen der Gruppenauswahl.

## Hefte von Freunden ansehen

Hat ein Freund mehrere Hefte, lassen sie sich in seinem Profil unter „Hefte“ antippen. Die Ansicht (`/profile/booklets/<ID>?userId=…`) zeigt je Stempel „Vorhanden“ oder „Fehlt“ und ist schreibgeschützt.

- `getFriendBookletStamps(userId, ID)` liefert nur Stempel-IDs, nach ID sortiert, damit auch die Reihenfolge nichts über die Besuche verrät.
- Sichtbar sind nur Hefte gegenseitiger Freunde ohne Blockierung. Für verborgene und unbekannte Hefte ist die Antwort gleich (404).
- `getStampBooklets(userId)` nennt Freunden bei weiteren Heften weder ersten noch letzten Besuch. Ältere App-Versionen zeigen dort deshalb „noch leer“ neben dem richtigen Fortschritt.

## Datenmodell

- `StampBooklets.primaryOf` enthält beim Primärheft die Nutzer-ID, sonst `null`. Ein eindeutiger Index verhindert zwei Primärhefte.
- `Stampings.booklet` ohne Wert bedeutet Primärheft. So bleiben Besuche aus der Zeit vor den Heften und von älteren App-Versionen ohne Migration gültig. Beim ersten Öffnen der Hefte entsteht „Mein Stempelheft“ und übernimmt sie.
- Auswertungen nutzen `primaryVisits` aus `backend/hwb/srv/stamp-booklets.js`. **Jede neue Abfrage auf `Stampings` muss entscheiden, ob sie nur das Primärheft meint.**
- `GET Stampings` liefert Besuche aus anderen Heften nur der eigenen Person und nur bei Abfrage per ID oder mit Filter auf `booklet_ID`.
- Offline erfasste Stempel merken sich das Heft beim Stempeln. Ist es beim Übertragen gelöscht, erscheint der Besuch im Synchronisierungsstatus als nicht übertragen.

Grenzen: höchstens 10 Hefte je Person, Namen bis 60 Zeichen. Das Primärheft ist nicht löschbar. Das Löschen eines anderen Hefts löscht seine Stempel.

## Deployment

- Eine neue Tabelle und eine neue Spalte an `Stampings`, bestehende Daten bleiben unverändert. Backend vor der App ausliefern.
- **Supabase:** Das Backend sperrt die Tabelle beim Start selbst für die Data API, siehe [automatische Absicherung](data-api-access-review.md).
- **Rollback:** Ein älteres Backend startet danach nur mit `DEPLOY_ON_START=false` und zählt dann die Stempel aller Hefte zusammen.
- **Lokal:** `db.sqlite` ist aktualisiert. Eine vorhandene `db.local.db` löschen, damit sie neu angelegt wird.
