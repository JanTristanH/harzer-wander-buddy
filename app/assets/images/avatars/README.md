# Standard-Avatare

`bear.webp`, `fox.webp` und `lynx.webp` sind eigene, mit dem eingebauten Imagegen-Tool generierte Illustrationen für das Onboarding. Die Ausgaben wurden auf 512 × 512 Pixel verkleinert. Die vierte Auswahl „Kein Avatar“ verwendet das bestehende User-Icon.

Der Server veröffentlicht dieselben Dateien aus `backend/hwb/catalogue/avatars`. Bei einem Austausch beide Kopien ersetzen und in `backend/hwb/srv/default-avatars.js` und `app/lib/default-avatars.ts` neue IDs vergeben.

## Generierungs-Prompt

Ein separater Aufruf je Tier; `{animal}` war `bear`, `fox` beziehungsweise `lynx`. Kein Referenzbild, kein transparenter Hintergrund.

> Use case: illustration-story. Asset: one square default profile avatar for a friendly German hiking app. A single charming {animal} character, head and shoulders, facing forward, wearing a muted forest green hiking neckerchief. Warm hand-painted storybook illustration with subtle watercolor paper texture, simple rounded forms, tiny black eyes, welcoming smile. Centered on a plain warm ivory #F7F4EC square background, generous padding to allow circular cropping. Earthy brown, terracotta and sage palette. No text, no frame, no scenery, no logos. Cohesive cozy woodland mascot style, legible at 80 pixels. Generate only this one character.
