---
name: leaving-pr-comments
description: Verwenden, sobald ein Agent im Auftrag des Nutzers Kommentare auf GitHub hinterlässt (PR-Kommentare, Inline-Reviews, Antworten an Bots oder Reviewer).
---

# PR-Kommentare hinterlassen

Basiert auf `leaving-pr-comments` aus [t3dotgg/tstack](https://github.com/t3dotgg/tstack)
(MIT, siehe `../LICENSE-tstack`).

Jedem im Auftrag des Nutzers geschriebenen Kommentar diese GitHub-Hinweisbox
voranstellen:

```md
> [!NOTE]
> 🤖 **<Modell> antwortet im Auftrag von <Nutzer>**

Hier beginnt der eigentliche Kommentar.
```

Lesbaren Modellnamen laut Harness verwenden und Namen oder GitHub-Login des
Nutzers. Nur den Harness-Namen nennen, wenn kein Modellname bekannt ist; nie
raten oder ein anderes Modell nennen.

Die Zuordnung steht in der Box, die eigentliche Antwort außerhalb. Die
Kontextzeile beginnt mit dem Roboter-Emoji. Keine Trennlinie, Überschrift,
Signatur oder zweite Zuordnung.

Gilt für PR-Kommentare, Inline-Review-Kommentare, Antworten an Bots oder
Reviewer und schriftliche Begründungen vor dem Schließen oder Verwerfen von
Feedback. Nicht für PR-Beschreibungen, Commit-Nachrichten oder Text, den der
Nutzer ausdrücklich wörtlich ohne Zuordnung posten will.

Direkter Stil (Deutsch):

- Mit dem Ergebnis beginnen.
- Relevanten Code, Verhalten, Check oder Reproduktion nennen.
- Knapp, ohne Füllwörter, Dank-Floskeln oder Statusgeplauder.
- Belegte Fakten von Einschätzungen trennen.

Vor dem Posten den gesamten Kommentar samt Zitaten und Anhängen auf Geheimnisse
und Privates prüfen (kein Testzugang aus `AGENTS.md`). Die Markdown-Vorschau
prüfen, damit Zitate und Leerzeilen richtig dargestellt werden. Nach dem Posten
verifizieren, dass GitHub die URL des Kommentars oder Reviews zurückgegeben hat.
Einen Review-Thread erst schließen, nachdem die Antwort erfolgreich gepostet wurde.
