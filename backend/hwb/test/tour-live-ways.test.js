const assert = require('node:assert/strict');
const { test } = require('node:test');
const { limited, createLiveWays, withLiveWays, repeatedShare, toLine } = require('../srv/live-ways');

const places = new Map([['p', { ID: 'p', x: 0 }], ['q', { ID: 'q', x: 3000 }], ['a', { ID: 'a', x: 1000 }], ['b', { ID: 'b', x: 2000 }]]);
const positionString = '10.5;51.8;0;10.5;51.81;0;';
const response = (duration, distanceMeters) => ({ routes: [{ duration: `${duration}s`, distanceMeters }] });
const walk = (ID, fromPoi, toPoi, distanceMeters) =>
  ({ ID, fromPoi, toPoi, travelMode: 'walk', distanceMeters, durationSeconds: distanceMeters * 0.9 });

function live(calculate, start = { x: -100 }) {
  return createLiveWays({
    start, places, calculate,
    distanceBetween: (a, b) => Math.abs(a.x - b.x),
    toSegment: async (fromPoi, toPoi, mode, found) => found && {
      ...walk(`new:${fromPoi}>${toPoi}`, fromPoi, toPoi, found.routes[0].distanceMeters), source: 'osm', positionString,
    },
  });
}

test('parking spots nearby are sorted by the time to drive there', async () => {
  // The view gives every row the ID of the search.
  const parking = [{ ID: 'search', NeighborsID: 'p', x: 0 }, { ID: 'search', NeighborsID: 'q', x: 3000 }];
  const slowTo = slow => live(async (_, to) => response(to.x === slow ? 1800 : 300, 1000));
  assert.deepEqual((await slowTo(0).sortParking(parking)).map(spot => spot.NeighborsID), ['q', 'p']);
  assert.deepEqual((await slowTo(3000).sortParking(parking)).map(spot => spot.NeighborsID), ['p', 'q']);
  assert.equal(await live(async () => null).sortParking(parking), parking);
  assert.equal(await live(() => assert.fail(), { x: -50_000 }).sortParking(parking), parking);
});

test('only stored detours that a round would use are calculated again', async () => {
  const edges = [walk('1', 'p', 'a', 5000), walk('2', 'a', 'p', 1100), walk('3', 'a', 'b', 9000), walk('4', 'b', 'a', 5000)];
  const requests = [];
  const ways = live(async (from, to) => {
    requests.push(`${from.ID}>${to.ID}`);
    return response(1, to.ID === 'a' && from.ID === 'p' ? 1200 : 9500);
  });
  // The first two edges are the best round, then also the third one.
  const seen = [];
  const result = await ways.shortenWalks(edges, edge => edge.ID === '4', async estimated => {
    seen.push(estimated.map(edge => edge.distanceMeters));
    return [{ path: estimated.slice(0, seen.length + 1) }];
  });
  assert.deepEqual(seen, [[1300, 1100, 1300, 5000], [1200, 1100, 1300, 5000]]);
  assert.deepEqual(requests, ['p>a', 'a>b']);
  assert.deepEqual(result.map(edge => edge.ID), ['new:p>a', '2', '3', '4']);
  // The longer way is kept as well, so the next search knows it.
  assert.deepEqual([...ways.segments.keys()], ['new:p>a', 'new:a>b']);
});

test('a new walk replaces the stored one if it is faster, or as fast and shorter', async () => {
  // A new walk of 2900 m takes 2610 s.
  const shortened = async (stored, distance) => (await live(async () => response(1, distance))
    .shortenWalks([{ ...walk('1', 'p', 'a', 3000), durationSeconds: stored }], () => false,
      async estimated => [{ path: estimated }])).map(edge => edge.ID);
  assert.deepEqual(await shortened(2700, 2900), ['new:p>a']);
  assert.deepEqual(await shortened(2610, 2900), ['new:p>a']);
  assert.deepEqual(await shortened(2600, 2900), ['1']);
  assert.deepEqual(await shortened(2700, 3000), ['1']);
});

test('a round avoids going back the same way unless the other way is too long', async () => {
  const back = '10.5;51.82;0;10.5;51.8;0;';
  const other = '10.5;51.82;0;10.51;51.81;0;10.5;51.8;0;';
  const path = [walk('1', 'p', 'a', 2200), walk('2', 'a', 'p', 2200)];
  const route = { id: '1;2', path, distance: 4400, duration: 3960 };
  const avoid = async distanceMeters => {
    const ways = createLiveWays({
      start: {}, places, calculate: async (from, _, __, { alternative }) =>
        (from.ID === 'a' && alternative === 1 ? response(1, distanceMeters) : null),
      distanceBetween: () => 0,
      toSegment: async (from, to, _, found) => found && { ...walk('other', from, to, distanceMeters), positionString: other },
    });
    const [result] = await ways.avoidRepeats([route], edge => (edge.ID === '1' ? '10.5;51.8;0;10.5;51.82;0;' : back),
      { maxDuration: 7200, maxDistance: 10_000 });
    return [result.id, result.distance, [...ways.segments.keys()]];
  };
  assert.ok(repeatedShare([toLine(back), toLine(back)]) > 0.4);
  assert.deepEqual(await avoid(2500), ['1;other', 4700, ['other']]);
  assert.deepEqual(await avoid(2700), ['1;2', 4400, []]);
});

test('drives there and back are only given together', async () => {
  const path = [walk('1', 'p', 'a', 1), walk('2', 'a', 'p', 1)];
  const both = live(async from => response(from.ID === 'p' ? 700 : 600, 5000));
  assert.deepEqual(await both.getDrives({ path }), {
    driveThere: { durationSeconds: 600, distanceMeters: 5000 }, driveBack: { durationSeconds: 700, distanceMeters: 5000 } });
  assert.deepEqual(await live(async from => (from.ID === 'p' ? null : response(600, 5000))).getDrives({ path }), {});
});

test('the service gets at most eight requests at a time and serves four searches', async () => {
  let running = 0;
  let most = 0;
  const calculate = async () => {
    most = Math.max(most, running += 1);
    await new Promise(setImmediate);
    running -= 1;
    return response(300, 1000);
  };
  const parking = Array.from({ length: 20 }, (_, i) => ({ NeighborsID: String(i), x: i }));
  let done;
  const wait = new Promise(resolve => { done = resolve; });
  const options = { start: { x: 0 }, places, calculate, distanceBetween: (a, b) => Math.abs(a.x - b.x) };
  const searches = Array.from({ length: 5 }, () => withLiveWays(options, async ways => {
    await ways?.sortParking(parking);
    await wait;
    return Boolean(ways);
  }));
  done();
  assert.deepEqual(await Promise.all(searches), [true, true, true, true, false]);
  assert.equal(most, 8);
});

test('a request that waits for a place gives up when its time is over', async () => {
  let free;
  const busy = Array.from({ length: 8 }, () => limited(Date.now() + 5000, () => new Promise(resolve => {
    const before = free;
    free = () => { before?.(); resolve(); };
  })));
  assert.equal(await limited(Date.now() + 20, () => assert.fail()), null);
  const next = limited(Date.now() + 5000, async timeout => timeout > 0);
  free();
  assert.equal(await next, true);
  await Promise.all(busy);
  assert.equal(await limited(Date.now() + 1000, async () => 'free'), 'free');
});
