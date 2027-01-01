import { Platform } from 'react-native';

import type { TourPathEntry } from '@/lib/api';
import { shareGpx } from '@/lib/share-gpx';
import { isDriveTravelMode } from '@/lib/tour-elevation';
import { buildTourGpx } from '@/lib/tour-gpx';

// Komoot only documents importing files, so the app hands over a GPX file and the user saves the
// tour in Komoot. Neither the share sheet nor the browser reports whether that happened.
// https://support.komoot.com/hc/en-us/articles/10115477099674-Export-and-import-Routes-and-Activities
const IMPORT_PATH = 'im Profil unter „Gespeicherte Routen“ über „Importieren“';

export function komootTexts() {
  return Platform.OS === 'web' ? {
    action: 'Für Komoot herunterladen',
    description: `„Für Komoot herunterladen“ lädt deine Tour als GPX-Datei. Importiere sie danach auf komoot.com ${IMPORT_PATH}.`,
    next: 'Die GPX-Datei wird heruntergeladen. Importiere sie jetzt auf komoot.com. Wie das geht, steht in den Details.',
  } : {
    action: 'An Komoot übergeben',
    description: `„An Komoot übergeben“ öffnet das Teilen-Menü mit deiner Tour als GPX-Datei. Wähle dort Komoot und speichere die Tour in Komoot. Fehlt Komoot im Menü, sichere die Datei und importiere sie in der Komoot-App oder auf komoot.com ${IMPORT_PATH}.`,
    next: 'Wenn du Komoot ausgewählt hast, speichere die Tour dort. Fehlte Komoot, hilft der Hinweis in den Details.',
  };
}

/** Komoot plans walks, so driving legs are left out and every walk between them becomes its own track. */
export function komootDrivingNote(path: TourPathEntry[]) {
  return path.some(({ travelTime }) => isDriveTravelMode(travelTime?.travelMode))
    ? 'Autofahrten sind für Komoot nicht enthalten. Jeder Wanderabschnitt dazwischen ist in der Datei eine eigene Tour.'
    : undefined;
}

export async function handTourToKomoot(name: string, path: TourPathEntry[]) {
  const file = buildTourGpx(name, path, 'walks');
  await shareGpx(file.fileName, file.content, 'Komoot auswählen');
}
