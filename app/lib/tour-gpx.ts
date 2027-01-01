import type { TourPathEntry } from './api';
import { isDriveTravelMode } from './tour-elevation';

function xml(value: string) {
  // XML 1.0 disallows these control characters, even in escaped text.
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** Backend stores longitude;latitude;0 triples. The zero is NOT measured elevation. */
export function parseTourGeometry(positionString?: string) {
  const values = (positionString ?? '').trim().replace(/;$/, '').split(';');
  if (values.length < 6 || values.length % 3 !== 0) {
    throw new Error('Für diese Tour fehlen vollständige Wegdaten. Bitte lade die Tour mit Internetverbindung neu.');
  }
  const points: { latitude: number; longitude: number }[] = [];
  for (let index = 0; index < values.length; index += 3) {
    const longitude = Number(values[index]);
    const latitude = Number(values[index + 1]);
    if (!values[index].trim() || !values[index + 1].trim() ||
      !Number.isFinite(longitude) || !Number.isFinite(latitude) ||
      Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
      throw new Error('Die Wegdaten dieser Tour sind ungültig. Bitte lade die Tour neu.');
    }
    points.push({ latitude, longitude });
  }
  return points;
}

/** `walks` leaves out driving legs and joins the walking legs between them. */
export type TourGpxMode = 'stages' | 'connected' | 'walks';

export function buildTourGpx(name: string, path: TourPathEntry[], exportMode: TourGpxMode = 'stages') {
  if (!path.length) {
    throw new Error('Für diese Tour sind noch keine Wegdaten verfügbar.');
  }
  const legs = [...path].sort((a, b) => a.rank - b.rank).map((entry) => {
    const type = isDriveTravelMode(entry.travelTime?.travelMode) ? 'driving' : 'hiking';
    const points = exportMode === 'walks' && type === 'driving' ? [] : parseTourGeometry(entry.travelTime?.positionString);
    return { points, type };
  });
  const track = (title: string, points: ReturnType<typeof parseTourGeometry>, type?: string) =>
    `  <trk><name>${xml(title)}</name>${type ? `<type>${type}</type>` : ''}<trkseg>\n${
      points.map(point => `    <trkpt lat="${point.latitude}" lon="${point.longitude}"/>`).join('\n')
    }\n  </trkseg></trk>`;
  const join = (parts: typeof legs) => parts.flatMap(leg => leg.points).filter((point, index, all) =>
    index === 0 || point.latitude !== all[index - 1].latitude || point.longitude !== all[index - 1].longitude);
  const walks = legs.reduce<(typeof legs)[]>((groups, leg, index) => {
    if (leg.type === 'driving') return groups;
    if (index === 0 || legs[index - 1].type === 'driving') groups.push([]);
    groups[groups.length - 1].push(leg);
    return groups;
  }, []);
  if (exportMode === 'walks' && !walks.length) throw new Error('Diese Tour enthält keine Wanderabschnitte.');
  // A single track AND segment makes importers see one continuous tour. For `connected`, the UI
  // explicitly explains that this also joins gaps and includes driving legs.
  const tracks = exportMode === 'walks'
    ? walks.map((walk, index) => track(walks.length > 1 ? `${name} – Abschnitt ${index + 1}` : name, join(walk), 'hiking'))
    : exportMode === 'connected'
    ? [track(name, join(legs), legs.every(leg => leg.type === legs[0].type) ? legs[0].type : undefined)]
    : legs.map((leg, index) => track(`${name} – Etappe ${index + 1}`, leg.points, leg.type));
  // GPX 1.1 wants the name before the copyright of the data.
  const copyright = path.some((entry) => entry.travelTime?.source === 'osm')
    ? '<copyright author="OpenStreetMap-Mitwirkende"><license>https://www.openstreetmap.org/copyright</license></copyright>'
    : '';
  return {
    fileName: `${name.normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'Tour'}.gpx`,
    content: `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Harzer Wander Buddy" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${xml(name)}</name>${copyright}</metadata>\n${tracks.join('\n')}\n</gpx>\n`,
  };
}
