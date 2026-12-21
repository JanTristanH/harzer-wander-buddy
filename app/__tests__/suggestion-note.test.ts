import { suggestionNote } from '@/lib/tour-automation';

test('a far start explains that the rounds begin at the nearest Harz parking spot', () => {
  const note = suggestionNote({ searchLimited: false, startParkingDistance: 166521 });
  expect(note).toContain('Der nächste Parkplatz im Harz ist rund 167 km Luftlinie von deinem Start entfernt.');
  expect(note).toContain('Die Runden starten an Parkplätzen im Harz. Zeit und Strecke sind Schätzwerte. Anreise und Pausen');
});

test('starts in or near the Harz and older saved suggestions keep the short note', () => {
  for (const startParkingDistance of [1460, 19999, null, undefined]) {
    expect(suggestionNote({ searchLimited: false, startParkingDistance })).toBe(
      'Zeit und Strecke sind Schätzwerte. Anreise und Pausen bitte zusätzlich einplanen.'
    );
  }
  expect(suggestionNote({ searchLimited: true })).toMatch(/^Die Suche wurde begrenzt\./);
});
