# Wander-Assistent in der App

Nutzer stellen eine Frage, und eine KI antwortet mit Stempelkarten, Lageskizzen und Listen. Der Einstieg steht im Tab „Touren“ und auf jeder regulären Stempelstelle. Ohne `EXPO_PUBLIC_ASSISTANT_URL` zeigt die App nirgends einen Assistenten.

Den Dienst selbst enthält das Repository `harzer-wander-buddy-website` unter `assistant/`. Dort stehen auch Betrieb, Limits und Modellwahl (`docs/wander-assistent.md`). Der Schlüssel für die KI liegt nur auf diesem Server und nie in der App.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `app/app/assistant.tsx` | Ansicht mit Gespräch und Eingabe |
| `app/lib/assistant-client.ts` | Anfrage an den Dienst, liest die Antwort zeilenweise |
| `app/components/assistant/library.tsx` | Bausteine, aus denen Antworten bestehen |
| `app/components/assistant/stamp-lookup.tsx` | ergänzt Namen, Fotos und Links aus den Stempeldaten der App |
| `backend/hwb/srv/content-policy.js` | erlaubt der Web-App die Verbindung zum Dienst |
| `app/components/assistant/service-library.spec.json` | Bausteine, die der Dienst verwendet |

Die KI nennt nur Nummern. Unbekannte Nummern zeigt die App nicht an. Übertragen werden die Frage, bis zu sechs frühere Fragen und Antworten und die Nummer der geöffneten Stempelstelle. Konto und Besuche bleiben in der App. Das Gespräch wird nicht gespeichert.

## Bausteine ändern

Dienst und App müssen dieselben Bausteine kennen. Ändert sich im Website-Repository `assistant/src/library.tsx`:

1. Dort `npm run build` ausführen und `assistant/generated/library.spec.json` hierher kopieren.
2. `library.tsx` anpassen, bis `assistant-screen.test.tsx` besteht.
3. Erst die App veröffentlichen, dann den Dienst. Ältere App-Versionen lassen unbekannte Bausteine weg.

## Lokal starten

Dienst wie im Website-Repository beschrieben starten, mit `ALLOW_APPS=true` und dem Port der Web-App in `ALLOWED_ORIGINS`. Danach die App mit `EXPO_PUBLIC_ASSISTANT_URL=http://localhost:8787` starten.

## Freischalten

1. Dienst mit HTTPS betreiben, `https://app.harzer-wander-buddy.de` in `ALLOWED_ORIGINS` aufnehmen und `ALLOW_APPS=true` setzen.
2. Den Assistenten in der Datenschutzerklärung der App (`backend/hwb/srv/legal-content.js`) ergänzen und rechtlich prüfen lassen. Die Angaben im App Store und bei Google Play anpassen. Der Link in der Ansicht führt zum Abschnitt auf der Website; er erscheint dort erst, wenn die Website den Assistenten ebenfalls anbietet.
3. `EXPO_PUBLIC_ASSISTANT_URL` ohne Schrägstrich am Ende setzen: in der EAS-Umgebung für iOS und Android, als Build-Argument des Docker-Images für die Web-App. Das Image erlaubt dem Browser dann auch die Verbindung zum Dienst (`backend/hwb/srv/content-policy.js`).
